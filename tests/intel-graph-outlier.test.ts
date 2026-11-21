/**
 * AXIOS outlier transforms: CT records + Cert Spotter fallback, passive DNS (mnemonic free; SecurityTrails /
 * VirusTotal / CIRCL keyed), favicon MurmurHash3 (checked against Python mmh3) + Shodan/FOFA pivots, RDAP,
 * needs-key states, SSRF refusal. HTTP is a recorded test double; parsers see real-shaped payloads.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { getTransform } from "@/lib/intel-graph/transforms"
import { runTransform } from "@/lib/intel-graph/service"
import { listConnectors, probeConnector } from "@/lib/intel-graph/connectors"
import { classifySelector, nodeId } from "@/lib/intel-graph/model"
import {
  base64Lines, certEntities, faviconHashes, iconHrefs, murmur3, parseCertSpotter, parseCircl, parseCrtSh, parseFofa, parseMnemonic,
  parseRdap, parseSecurityTrails, parseShodanFaviconSearch, parseVirusTotal, pdnsEntities,
} from "@/lib/intel-graph/connectors/outlier"
import type { TransformCtx, TransformResolver } from "@/lib/intel-graph/transforms"

const KEYS = ["SHODAN_API_KEY", "VIRUSTOTAL_API_KEY", "SECURITYTRAILS_API_KEY", "CIRCL_PDNS_USER", "CIRCL_PDNS_PASSWORD", "FOFA_API_KEY", "CERTSPOTTER_API_KEY"]
const saved: Record<string, string | undefined> = {}
beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k]
    delete process.env[k]
  }
})
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

type Route = [RegExp, number, unknown, Record<string, string>?]
function fakeFetch(routes: Route[]) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  const f = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, headers: (init?.headers || {}) as Record<string, string> })
    const r = routes.find(([re]) => re.test(u))
    if (!r) return new Response("not found", { status: 404 })
    const body = r[2] instanceof Uint8Array || typeof r[2] === "string" ? (r[2] as BodyInit) : JSON.stringify(r[2])
    return new Response(body, { status: r[1], headers: r[3] || {} })
  }) as unknown as typeof fetch
  return { f, calls }
}
const resolver = (map: Record<string, string[]>): TransformResolver => ({
  resolve4: async (h) => map[h] || [],
  resolve6: async () => [],
  resolveMx: async () => [],
  resolveNs: async () => [],
  resolveTxt: async () => [],
  reverse: async () => [],
})
const ok = <T,>(r: T) => r as T & { ok: true; entities: Array<{ type: string; value: string; props?: Record<string, string>; linkProps?: Record<string, string>; related?: Array<{ type: string; value: string }> }>; messages: string[]; inputProps?: Record<string, string> }

describe("favicon MurmurHash3", () => {
  it("matches Python mmh3.hash() exactly (Shodan/FOFA compatibility)", () => {
    const vectors: Array<[string, number]> = [["", 0], ["a", 1009084850], ["ab", -1681926305], ["abc", -1277324294], ["abcd", 1139631978], ["foo", -156908512], ["hello world!", 774705101]]
    for (const [s, h] of vectors) expect(murmur3(Buffer.from(s))).toBe(h)
    // mmh3.hash(codecs.encode(b, "base64")) computed with Python mmh3 5.x
    expect(faviconHashes(Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * 7 + 3) % 256))).mmh3).toBe(-1067620258)
    expect(faviconHashes(Buffer.from(Array.from({ length: 57 }, (_, i) => (i * 13) % 251))).mmh3).toBe(1228014345)
    expect(base64Lines(Buffer.alloc(100)).split("\n").map((l) => l.length)).toEqual([76, 60, 0])
  })
  it("finds icon links in HTML and resolves them against the page URL", () => {
    const html = `<link rel="stylesheet" href="/a.css"><link rel="icon" type="image/png" href="/static/fav.png"><link rel='shortcut icon' href='https://cdn.example.net/x.ico'><link rel="icon" href="data:image/png;base64,AA">`
    expect(iconHrefs(html, "https://example.com/home")).toEqual(["https://example.com/static/fav.png", "https://cdn.example.net/x.ico"])
  })
  it("fetches the favicon from a public host and hashes it locally", async () => {
    const icon = new Uint8Array(Array.from({ length: 3000 }, (_, i) => (i * 7 + 3) % 256))
    const { f, calls } = fakeFetch([
      [/^https:\/\/example\.com\/$/, 200, '<html><link rel="icon" href="/i/fav.ico"></html>', { "content-type": "text/html" }],
      [/\/i\/fav\.ico$/, 200, icon, { "content-type": "image/x-icon" }],
    ])
    const r = ok(await getTransform("sd.DomainToFaviconHash")!.run({ type: "domain", value: "example.com" }, { fetchImpl: f, resolver: resolver({ "example.com": ["93.184.215.14"] }) }))
    expect(r.ok).toBe(true)
    expect(r.entities[0]).toMatchObject({ type: "fingerprint", value: "favicon-mmh3:-1067620258" })
    expect(r.entities[0].props).toMatchObject({ favicon_url: "https://example.com/i/fav.ico", shodan_query: "http.favicon.hash:-1067620258", fofa_query: 'icon_hash="-1067620258"' })
    expect(r.inputProps).toEqual({ favicon_mmh3: "-1067620258" })
    expect(calls.map((c) => c.url)).toEqual(["https://example.com/", "https://example.com/i/fav.ico"])
    expect(classifySelector("favicon-mmh3:-1067620258")).toBe("fingerprint")
  })
  it("refuses targets that resolve to private / fake-proxy space and redirects into it — before any fetch", async () => {
    const { f, calls } = fakeFetch([[/.*/, 200, "x"]])
    const r = await getTransform("sd.DomainToFaviconHash")!.run({ type: "domain", value: "intranet.example" }, { fetchImpl: f, resolver: resolver({ "intranet.example": ["10.0.0.5"] }) })
    expect(r).toMatchObject({ ok: false, error: "non_public_or_unresolvable" })
    expect(calls).toEqual([])
    const r2 = await getTransform("sd.DomainToFaviconHash")!.run({ type: "domain", value: "proxy.example" }, { fetchImpl: f, resolver: resolver({ "proxy.example": ["198.18.0.7"] }) })
    expect(r2.ok).toBe(false)
    const redir = fakeFetch([[/^https:\/\/pub\.example\/$/, 302, "", { location: "http://127.0.0.1/admin" }], [/.*/, 200, "x"]])
    const r3 = await getTransform("sd.DomainToFaviconHash")!.run({ type: "domain", value: "pub.example" }, { fetchImpl: redir.f, resolver: resolver({ "pub.example": ["93.184.215.14"] }) })
    expect(r3.ok).toBe(false)
    expect(redir.calls.some((c) => c.url.includes("127.0.0.1"))).toBe(false)
  })
})

describe("certificate transparency", () => {
  const crt = [
    { issuer_name: "C=US, O=Let's Encrypt, CN=R11", common_name: "a.example.com", name_value: "a.example.com", id: 2, not_before: "2025-01-02T00:00:00", not_after: "2025-04-02T00:00:00", serial_number: "0AB" },
    { issuer_name: "C=US, O=Let's Encrypt, CN=R11", common_name: "a.example.com", name_value: "a.example.com\n*.a.example.com", id: 3, not_before: "2025-01-02T00:00:00", not_after: "2025-04-02T00:00:00", serial_number: "0ab" },
    { issuer_name: "C=US, O=DigiCert Inc, CN=DigiCert TLS RSA SHA256 2020 CA1", common_name: "example.com", name_value: "example.com\nwww.example.com", id: 1, not_before: "2026-01-15T00:00:00", not_after: "2027-01-15T23:59:59", serial_number: "0c1f" },
  ]
  it("parses crt.sh (precert+leaf merged by serial, newest first) into certificate nodes with SAN links", () => {
    const certs = parseCrtSh(crt)
    expect(certs.map((c) => c.key)).toEqual(["serial:0c1f", "serial:0ab"])
    expect(certs[1].names).toEqual(["a.example.com", "*.a.example.com"])
    const e = certEntities(certs, 10)
    expect(e[0]).toMatchObject({ type: "certificate", value: "serial:0c1f", props: { not_before: "2026-01-15T00:00:00.000Z", issuer: expect.stringContaining("DigiCert"), source: "crt.sh", ct_url: "https://crt.sh/?id=1" } })
    expect(e[0].label).toContain("DigiCert TLS RSA SHA256 2020 CA1")
    expect(e[1].related?.map((r) => r.value)).toEqual(["a.example.com"])
  })
  it("falls back to Cert Spotter when crt.sh fails, and says so", async () => {
    const cs = [{ id: "1", cert_sha256: "AB".repeat(32), dns_names: ["example.com", "www.example.com"], issuer: { friendly_name: "Sectigo", name: "C=GB, O=Sectigo Limited, CN=Sectigo RSA DV" }, not_before: "2026-03-01T00:00:00Z", not_after: "2026-09-01T00:00:00Z" }]
    const { f, calls } = fakeFetch([[/crt\.sh/, 502, "<html>bad gateway</html>"], [/api\.certspotter\.com/, 200, cs]])
    const r = ok(await getTransform("sd.DomainToCertificates")!.run({ type: "domain", value: "example.com" }, { fetchImpl: f }))
    expect(r.entities[0]).toMatchObject({ value: `sha256:${"ab".repeat(32)}`, props: { source: "Cert Spotter" } })
    expect(r.messages[0]).toMatch(/crt\.sh unavailable \(HTTP 502\) — served by Cert Spotter/)
    expect(calls[1].url).toContain("include_subdomains=true")
    expect(calls[1].headers.authorization).toBeUndefined()
    process.env.CERTSPOTTER_API_KEY = "cs-key"
    const both = fakeFetch([[/crt\.sh/, 503, ""], [/certspotter/, 429, {}]])
    const r2 = await getTransform("sd.DomainToCertificates")!.run({ type: "domain", value: "example.com" }, { fetchImpl: both.f })
    expect(r2).toMatchObject({ ok: false, error: "rate_limited", detail: expect.stringContaining("crt.sh failed (HTTP 503)") })
    expect(both.calls[1].headers.authorization).toBe("Bearer cs-key")
    expect(parseCertSpotter([{ dns_names: [] }])).toEqual([])
  })
})

describe("passive DNS", () => {
  const mn = { data: [
    { query: "example.com", answer: "93.184.215.14", rrtype: "a", firstSeenTimestamp: 0, lastSeenTimestamp: 0, createdTimestamp: 1600000000000, lastUpdatedTimestamp: 1700000000000, times: 5 },
    { query: "example.com", answer: "93.184.215.14", rrtype: "a", firstSeenTimestamp: 1500000000000, lastSeenTimestamp: 1750000000000, times: 9 },
    { query: "example.com", answer: "edge.cdn.example.net.", rrtype: "cname", createdTimestamp: 1650000000000, lastUpdatedTimestamp: 1660000000000 },
    { query: "example.com", answer: "v=spf1 -all", rrtype: "txt" },
  ] }
  it("mnemonic: falls back to created/updated when seen=0; aggregates earliest first / latest last per counterpart", () => {
    const rows = parseMnemonic(mn)
    expect(rows[0].first).toBe(new Date(1600000000000).toISOString())
    const r = pdnsEntities(rows, { type: "domain", value: "example.com" }, "mnemonic", 50)
    expect(r.entities.map((e) => `${e.type}:${e.value}`)).toEqual(["ip:93.184.215.14", "domain:edge.cdn.example.net"])
    expect(r.entities[0].linkProps).toMatchObject({ first_seen: new Date(1500000000000).toISOString(), last_seen: new Date(1750000000000).toISOString(), rrtype: "a" })
    const ipView = pdnsEntities(parseMnemonic({ data: [{ query: "a.example", answer: "8.8.8.8", rrtype: "a", createdTimestamp: 1, lastUpdatedTimestamp: 2 }, { query: "b.example", answer: "1.1.1.1", rrtype: "a" }] }), { type: "ip", value: "8.8.8.8" }, "mnemonic", 50)
    expect(ipView.entities.map((e) => e.value)).toEqual(["a.example"])
  })
  it("SecurityTrails / VirusTotal / CIRCL payloads parse to the same row model", () => {
    expect(parseSecurityTrails({ records: [{ first_seen: "2019-01-01", last_seen: "2021-06-30", values: [{ ip: "1.2.3.4" }, { ip: "5.6.7.8" }] }] }, "x.com")).toEqual([
      { rrname: "x.com", rrtype: "a", rdata: "1.2.3.4", first: "2019-01-01T00:00:00.000Z", last: "2021-06-30T00:00:00.000Z" },
      { rrname: "x.com", rrtype: "a", rdata: "5.6.7.8", first: "2019-01-01T00:00:00.000Z", last: "2021-06-30T00:00:00.000Z" },
    ])
    expect(parseVirusTotal({ data: [{ attributes: { host_name: "X.com", ip_address: "1.2.3.4", date: 1700000000 } }] })[0]).toMatchObject({ rrname: "x.com", rdata: "1.2.3.4", last: new Date(1700000000000).toISOString() })
    expect(parseCircl('{"rrname":"x.com.","rrtype":"A","rdata":"1.2.3.4","time_first":1500000000,"time_last":1600000000,"count":3}\nnot json\n')).toEqual([
      { rrname: "x.com", rrtype: "a", rdata: "1.2.3.4", first: new Date(1500000000000).toISOString(), last: new Date(1600000000000).toISOString(), count: "3" },
    ])
  })
  it("mnemonic transform calls the free API; private IPs never leave the box", async () => {
    const { f, calls } = fakeFetch([[/api\.mnemonic\.no\/pdns\/v3\/example\.com/, 200, mn]])
    const r = ok(await runTransform("sd.PassiveDNSMnemonic", { type: "domain", value: "example.com" }, { fetchImpl: f }))
    expect(r.entities).toHaveLength(2)
    expect(calls).toHaveLength(1)
    const p = await runTransform("sd.PassiveDNSMnemonic", { type: "ip", value: "192.168.1.1" }, { fetchImpl: f })
    expect(p).toMatchObject({ ok: false, error: "non_public_ip" })
    expect(calls).toHaveLength(1)
  })
  it("keyed providers send the key the provider expects", async () => {
    process.env.SECURITYTRAILS_API_KEY = "st"
    process.env.VIRUSTOTAL_API_KEY = "vt"
    process.env.CIRCL_PDNS_USER = "u"
    process.env.CIRCL_PDNS_PASSWORD = "p"
    const { f, calls } = fakeFetch([
      [/securitytrails\.com\/v1\/history\/x\.com\/dns\/a/, 200, { records: [] }],
      [/virustotal\.com\/api\/v3\/ip_addresses\/8\.8\.8\.8\/resolutions/, 200, { data: [] }],
      [/circl\.lu\/pdns\/query\/x\.com/, 200, '{"rrname":"x.com","rrtype":"A","rdata":"9.9.9.9","time_first":1,"time_last":2}'],
    ])
    expect((await runTransform("sd.PassiveDNSSecurityTrails", { type: "domain", value: "x.com" }, { fetchImpl: f })).ok).toBe(true)
    expect((await runTransform("sd.PassiveDNSVirusTotal", { type: "ip", value: "8.8.8.8" }, { fetchImpl: f })).ok).toBe(true)
    const c = ok(await runTransform("sd.PassiveDNSCIRCL", { type: "domain", value: "x.com" }, { fetchImpl: f }))
    expect(c.entities[0].value).toBe("9.9.9.9")
    expect(calls[0].headers.APIKEY).toBe("st")
    expect(calls[1].headers["x-apikey"]).toBe("vt")
    expect(calls[2].headers.authorization).toBe(`Basic ${Buffer.from("u:p").toString("base64")}`)
  })
})

describe("needs-key states", () => {
  const KEYED: Array<[string, { type: "domain" | "ip" | "fingerprint"; value: string }, string]> = [
    ["sd.PassiveDNSSecurityTrails", { type: "domain", value: "x.com" }, "SECURITYTRAILS_API_KEY"],
    ["sd.PassiveDNSVirusTotal", { type: "domain", value: "x.com" }, "VIRUSTOTAL_API_KEY"],
    ["sd.PassiveDNSCIRCL", { type: "ip", value: "8.8.8.8" }, "CIRCL_PDNS_USER + CIRCL_PDNS_PASSWORD"],
    ["sd.FaviconToShodanHosts", { type: "fingerprint", value: "favicon-mmh3:116323821" }, "SHODAN_API_KEY"],
    ["sd.FaviconToFOFAHosts", { type: "fingerprint", value: "favicon-mmh3:116323821" }, "FOFA_API_KEY"],
  ]
  it.each(KEYED)("%s returns needs_key without calling upstream", async (id, input, key) => {
    const { f, calls } = fakeFetch([[/.*/, 200, {}]])
    const r = await runTransform(id, input, { fetchImpl: f })
    expect(r).toMatchObject({ ok: false, error: "needs_key" })
    expect((r as { detail: string }).detail).toContain(key)
    expect(calls).toEqual([])
  })
  it("connector catalog: free ones ready, keyed ones needs-key, keys never echoed; ST probe needs key", async () => {
    process.env.FOFA_API_KEY = "fofa-secret-zz"
    const cs = listConnectors()
    const st = Object.fromEntries(cs.map((c) => [c.id, c.state]))
    expect(st).toMatchObject({ "ct-certs": "ready", "mnemonic-pdns": "ready", favicon: "ready", rdap: "ready", securitytrails: "needs-key", virustotal: "needs-key", "circl-pdns": "needs-key", fofa: "ready" })
    expect(JSON.stringify(cs)).not.toContain("fofa-secret-zz")
    expect(await probeConnector("securitytrails")).toEqual({ ok: false, detail: "needs key: SECURITYTRAILS_API_KEY" })
  })
})

describe("favicon pivots + RDAP", () => {
  it("Shodan favicon search and FOFA results become IPs with ports and hostnames; FOFA errors map honestly", async () => {
    const s = parseShodanFaviconSearch({ total: 3, matches: [{ ip_str: "1.2.3.4", port: 443, hostnames: ["origin.example.com"], org: "Acme" }, { ip_str: "1.2.3.4", port: 8443 }, { ip_str: "5.6.7.8", port: 80 }] }, 50)
    expect(s.entities.map((e) => e.value)).toEqual(["1.2.3.4", "5.6.7.8"])
    expect(s.entities[0]).toMatchObject({ linkProps: { port: "443" }, related: [{ value: "origin.example.com" }] })
    const fo = ok(parseFofa({ error: false, size: 1, results: [["9.9.9.9", "443", "https://panel.example.org:443", "example.org", "Login"]] }, 50))
    expect(fo.entities[0]).toMatchObject({ value: "9.9.9.9", linkProps: { port: "443", title: "Login" } })
    expect(fo.entities[0].related?.map((r) => r.value)).toEqual(["panel.example.org", "example.org"])
    expect(parseFofa({ error: true, errmsg: "[-700] Account Invalid" }, 5)).toMatchObject({ ok: false, error: "key_rejected" })
    expect(parseFofa({ error: true, errmsg: "[820031] F点余额不足" }, 5)).toMatchObject({ ok: false, error: "no_credits" })
    process.env.FOFA_API_KEY = "k"
    const { f, calls } = fakeFetch([[/fofa\.info/, 200, { error: false, results: [] }]])
    await runTransform("sd.FaviconToFOFAHosts", { type: "fingerprint", value: "favicon-mmh3:-1067620258" }, { fetchImpl: f })
    const qb = new URL(calls[0].url).searchParams.get("qbase64")!
    expect(Buffer.from(qb, "base64").toString()).toBe('icon_hash="-1067620258"')
    expect((await runTransform("sd.FaviconToFOFAHosts", { type: "fingerprint", value: "not a hash" }, { fetchImpl: f })).ok).toBe(false)
  })
  it("RDAP: dates, status, registrar, nameservers (domain) and network/CIDR (ip); redacted contacts skipped", () => {
    const d = parseRdap({
      status: ["client transfer prohibited"],
      events: [{ eventAction: "registration", eventDate: "1995-08-14T04:00:00Z" }, { eventAction: "expiration", eventDate: "2027-08-13T04:00:00Z" }, { eventAction: "last changed", eventDate: "2026-08-14T08:01:43Z" }],
      entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar, Inc."]]], publicIds: [{ identifier: "376" }] }, { roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "REDACTED FOR PRIVACY"]]] }],
      nameservers: [{ ldhName: "A.IANA-SERVERS.NET" }],
    }, "domain")
    expect(d.inputProps).toEqual({ rdap_registered: "1995-08-14T04:00:00.000Z", rdap_expires: "2027-08-13T04:00:00.000Z", rdap_last_changed: "2026-08-14T08:01:43.000Z", rdap_status: "client transfer prohibited" })
    expect(d.entities.map((e) => `${e.type}:${e.value}`)).toEqual(["organization:Example Registrar, Inc.", "domain:a.iana-servers.net"])
    const ip = parseRdap({ name: "GOGL", cidr0_cidrs: [{ v4prefix: "8.8.8.0", length: 24 }], events: [{ eventAction: "registration", eventDate: "2023-12-28T17:24:33-05:00" }], entities: [{ roles: ["registrant"], vcardArray: ["vcard", [["fn", {}, "text", "Google LLC"]]] }] }, "ip")
    expect(ip.inputProps).toMatchObject({ rdap_network: "GOGL", rdap_cidr: "8.8.8.0/24", rdap_registered: "2023-12-28T22:24:33.000Z" })
    expect(ip.entities[0]).toMatchObject({ type: "organization", value: "Google LLC" })
  })
  it("certificate and fingerprint node ids normalize", () => {
    expect(nodeId("certificate", "SERIAL:0C1F")).toBe("certificate:serial:0c1f")
    expect(nodeId("fingerprint", "Favicon-MMH3: -5")).toBe("fingerprint:favicon-mmh3:-5")
  })
})
