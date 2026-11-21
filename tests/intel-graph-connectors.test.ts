/**
 * Connector mesh: needs-key states, key-never-leaks, secret redaction, upstream parsers, error mapping.
 * Upstreams are injected (no network); every fixture mirrors the provider's documented response shape.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { getTransform, listTransformMeta } from "@/lib/intel-graph/transforms"
import { runTransform } from "@/lib/intel-graph/service"
import { listConnectors, probeConnector } from "@/lib/intel-graph/connectors"
import { parseDeHashed, parseLeakLookup, parseXposedOrNot, parseHibpBreaches } from "@/lib/intel-graph/connectors/leaks"
import { parseInternetDb, parseShodanDns, parseShodanHost } from "@/lib/intel-graph/connectors/shodan"

const KEYS = ["SHODAN_API_KEY", "HIBP_API_KEY", "DEHASHED_API_KEY", "LEAKLOOKUP_API_KEY", "INTELX_API_KEY", "INTELX_API_URL"]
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

type Call = { url: string; init: RequestInit }
function fakeFetch(handler: (url: string, init: RequestInit) => { status?: number; body: unknown }, calls: Call[] = []): typeof fetch {
  return (async (u: string | URL, init: RequestInit = {}) => {
    const url = String(u)
    calls.push({ url, init })
    const r = handler(url, init)
    return new Response(typeof r.body === "string" ? r.body : JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } })
  }) as unknown as typeof fetch
}
const explode = (() => {
  throw new Error("upstream must not be called without a key")
}) as unknown as typeof fetch

const KEYED: Array<[string, { type: Parameters<typeof runTransform>[1]["type"]; value: string }, string]> = [
  ["sd.IPToShodanHost", { type: "ip", value: "93.184.215.14" }, "SHODAN_API_KEY"],
  ["sd.DomainToShodanDNS", { type: "domain", value: "example.com" }, "SHODAN_API_KEY"],
  ["sd.EmailToBreachesHIBP", { type: "email", value: "a@example.com" }, "HIBP_API_KEY"],
  ["sd.DeHashedSearch", { type: "email", value: "a@example.com" }, "DEHASHED_API_KEY"],
  ["sd.LeakLookupSearch", { type: "username", value: "acme_ops" }, "LEAKLOOKUP_API_KEY"],
  ["sd.IntelXSearch", { type: "domain", value: "example.com" }, "INTELX_API_KEY"],
]

describe("needs-key state (no keys configured)", () => {
  it.each(KEYED)("%s returns needs_key without calling upstream", async (id, input, key) => {
    const r = await runTransform(id, input, { fetchImpl: explode })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toBe("needs_key")
      expect(r.detail).toContain(key)
    }
  })
  it("transform metadata + connector catalog report needs-key honestly", () => {
    const meta = listTransformMeta()
    for (const [id, , key] of KEYED) {
      const m = meta.find((x) => x.id === id)!
      expect(m.configured).toBe(false)
      expect(m.missing).toEqual([key])
      expect(m.cost).toBe("keyed")
    }
    const free = meta.filter((m) => m.cost === "free")
    expect(free.every((m) => m.configured)).toBe(true)
    const states = Object.fromEntries(listConnectors().map((c) => [c.id, c.state]))
    expect(states).toMatchObject({ shodan: "needs-key", hibp: "needs-key", dehashed: "needs-key", leaklookup: "needs-key", intelx: "needs-key", "shodan-internetdb": "ready", "hibp-catalog": "ready", xposedornot: "ready" })
  })
  it("probes report needs key, never call out", async () => {
    for (const id of ["shodan", "hibp", "intelx"]) {
      const p = await probeConnector(id, { fetchImpl: explode })
      expect(p.ok).toBe(false)
      expect(p.detail).toMatch(/needs key/)
    }
  })
  it("catalog never contains key material once configured", () => {
    process.env.SHODAN_API_KEY = "shodan-secret-value-123"
    process.env.DEHASHED_API_KEY = "dehashed-secret-value-456"
    const json = JSON.stringify(listConnectors()) + JSON.stringify(listTransformMeta())
    expect(json).not.toContain("shodan-secret-value-123")
    expect(json).not.toContain("dehashed-secret-value-456")
    expect(listConnectors().find((c) => c.id === "shodan")!.state).toBe("ready")
  })
})

describe("Shodan", () => {
  it("InternetDB (free) parses hostnames/CPEs/CVEs + ports onto the input", () => {
    const r = parseInternetDb("8.8.8.8", { ip: "8.8.8.8", ports: [53, 443], hostnames: ["dns.google"], cpes: ["cpe:/a:isc:bind:9.16.1"], vulns: ["CVE-2021-25216"], tags: ["dns"] })
    expect(r.entities.map((e) => `${e.type}:${e.value}`)).toEqual(["domain:dns.google", "technology:isc bind 9.16.1", "vulnerability:CVE-2021-25216"])
    expect(r.inputProps?.open_ports).toBe("53,443")
  })
  it("host lookup sends the key as a query param, parses services/org/CVEs", async () => {
    process.env.SHODAN_API_KEY = "k-shodan"
    const calls: Call[] = []
    const body = {
      ip_str: "203.0.113.7", org: "Example Hosting", asn: "AS64500", isp: "Example ISP", hostnames: ["web.example.com"], domains: ["example.com"],
      city: "Austin", region_code: "TX", country_name: "United States", os: "Linux", ports: [22, 443], vulns: ["CVE-2023-0001"],
      data: [{ port: 443, transport: "tcp", product: "nginx", version: "1.18.0", vulns: { "CVE-2021-23017": { cvss: 7.7, verified: false } } }, { port: 22, transport: "tcp", product: "OpenSSH", version: "8.2p1" }],
    }
    const r = await runTransform("sd.IPToShodanHost", { type: "ip", value: "203.0.113.7" }, { fetchImpl: fakeFetch(() => ({ body }), calls) })
    expect(calls[0].url).toBe("https://api.shodan.io/shodan/host/203.0.113.7?key=k-shodan")
    expect(r.ok).toBe(true)
    if (r.ok) {
      const ids = r.entities.map((e) => `${e.type}:${e.value}`)
      expect(ids).toEqual(expect.arrayContaining(["organization:Example Hosting", "domain:web.example.com", "location:Austin, TX, United States", "technology:nginx 1.18.0", "technology:OpenSSH 8.2p1", "vulnerability:CVE-2023-0001", "vulnerability:CVE-2021-23017"]))
      expect(r.entities.find((e) => e.value === "CVE-2021-23017")!.props!.cvss).toBe("7.7")
      expect(r.inputProps).toMatchObject({ open_ports: "22,443", os: "Linux", asn: "AS64500" })
    }
  })
  it("DNS chains subdomain → A/CNAME via related", () => {
    const r = parseShodanDns("example.com", { subdomains: ["www", "mail"], data: [{ subdomain: "www", type: "A", value: "93.184.215.14" }, { subdomain: "mail", type: "CNAME", value: "mx.example.net." }, { subdomain: "", type: "NS", value: "a.iana-servers.net" }] }, 100)
    const www = r.entities.find((e) => e.value === "www.example.com")!
    expect(www.related).toEqual([expect.objectContaining({ type: "ip", value: "93.184.215.14", link: "A" })])
    expect(r.entities.find((e) => e.value === "mail.example.com")!.related![0]).toMatchObject({ type: "domain", value: "mx.example.net", link: "CNAME" })
  })
  it("maps 401/402/429 and refuses private IPs", async () => {
    process.env.SHODAN_API_KEY = "k"
    for (const [status, err] of [[401, "key_rejected"], [402, "no_credits"], [429, "rate_limited"]] as const) {
      const r = await runTransform("sd.IPToShodanHost", { type: "ip", value: "8.8.4.4" }, { fetchImpl: fakeFetch(() => ({ status, body: { error: "x" } })) })
      expect(r.ok ? "" : r.error).toBe(err)
    }
    const priv = await runTransform("sd.IPToShodanInternetDB", { type: "ip", value: "10.1.2.3" }, { fetchImpl: explode })
    expect(priv.ok ? "" : priv.error).toBe("non_public_ip")
    const host = parseShodanHost("1.1.1.1", {}, 10)
    expect(host.entities).toEqual([])
  })
  it("probe reads plan + credits", async () => {
    process.env.SHODAN_API_KEY = "k"
    const p = await probeConnector("shodan", { fetchImpl: fakeFetch(() => ({ body: { plan: "dev", query_credits: 100, scan_credits: 100 } })) })
    expect(p).toEqual({ ok: true, detail: "plan dev · query credits 100 · scan credits 100" })
  })
})

describe("leak databases", () => {
  it("HIBP account lookup sends hibp-api-key and links breached sites", async () => {
    process.env.HIBP_API_KEY = "k-hibp"
    const calls: Call[] = []
    const r = await runTransform("sd.EmailToBreachesHIBP", { type: "email", value: "a@example.com" }, {
      fetchImpl: fakeFetch(() => ({ body: [{ Name: "Adobe", Title: "Adobe", Domain: "adobe.com", BreachDate: "2013-10-04", PwnCount: 152445165, DataClasses: ["Email addresses", "Password hints"], IsVerified: true, Description: "<a>x</a> desc" }] }), calls),
    })
    expect(calls[0].url).toContain("/breachedaccount/a%40example.com?truncateResponse=false")
    expect((calls[0].init.headers as Record<string, string>)["hibp-api-key"]).toBe("k-hibp")
    expect(r.ok && r.entities[0]).toMatchObject({ type: "breach", value: "Adobe", related: [{ type: "domain", value: "adobe.com", link: "breached site" }] })
    const nf = await runTransform("sd.EmailToBreachesHIBP", { type: "email", value: "b@example.com" }, { fetchImpl: fakeFetch(() => ({ status: 404, body: "" })) })
    expect(nf.ok && nf.entities).toEqual([])
    expect(parseHibpBreaches([], "x").entities).toEqual([])
  })
  it("XposedOrNot free parser (nested array shape)", () => {
    expect(parseXposedOrNot({ breaches: [["Adobe", "Canva"]] }).entities.map((e) => e.value)).toEqual(["Adobe", "Canva"])
    expect(parseXposedOrNot({ Error: "Not found" }).entities).toEqual([])
    const big = parseXposedOrNot({ breaches: [["a", "b", "c"]] }, 2)
    expect(big.entities).toHaveLength(2)
    expect(big.messages[0]).toMatch(/3 breaches; showing 2/)
  })
  it("DeHashed: v2 request shape; groups by database; secrets NEVER imported", async () => {
    process.env.DEHASHED_API_KEY = "k-dh"
    const calls: Call[] = []
    const body = {
      balance: 42, total: 2,
      entries: [
        { id: "1", email: ["a@example.com"], username: ["acme_a"], password: ["Hunter2-PLAINTEXT"], hashed_password: ["$2y$10$HASHVALUE"], name: ["Alex Example"], phone: ["+15551230000"], ip_address: ["198.51.100.4"], database_name: "ExampleForum" },
        { id: "2", email: ["a@example.com", "alt@example.org"], database_name: "ExampleShop" },
      ],
    }
    const r = await runTransform("sd.DeHashedSearch", { type: "email", value: "a@example.com" }, { fetchImpl: fakeFetch(() => ({ body }), calls) })
    expect(calls[0].url).toBe("https://api.dehashed.com/v2/search")
    expect((calls[0].init.headers as Record<string, string>)["Dehashed-Api-Key"]).toBe("k-dh")
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ query: 'email:"a@example.com"', page: 1, de_dupe: true })
    expect(r.ok).toBe(true)
    const dump = JSON.stringify(r)
    expect(dump).not.toContain("Hunter2-PLAINTEXT")
    expect(dump).not.toContain("HASHVALUE")
    if (r.ok) {
      const forum = r.entities.find((e) => e.value === "ExampleForum")!
      expect(forum.props!.has_secrets).toMatch(/^yes \(password, hashed_password\)/)
      expect(forum.related!.map((x) => `${x.type}:${x.value}`)).toEqual(expect.arrayContaining(["username:acme_a", "person:Alex Example", "phone:+15551230000", "ip:198.51.100.4"]))
      expect(forum.related!.some((x) => x.value === "a@example.com")).toBe(false)
      expect(r.entities.find((e) => e.value === "ExampleShop")!.related!.map((x) => x.value)).toEqual(["alt@example.org"])
      expect(r.messages[0]).toContain("balance 42")
    }
    expect(parseDeHashed({ entries: [] }, "x", 10).entities).toEqual([])
  })
  it("Leak-Lookup: form POST, public tier names-only, private records redacted, error strings mapped", async () => {
    process.env.LEAKLOOKUP_API_KEY = "k-ll"
    const calls: Call[] = []
    const pub = await runTransform("sd.LeakLookupSearch", { type: "email", value: "a@example.com" }, { fetchImpl: fakeFetch(() => ({ body: { error: "false", message: { "example-forum.com": [], "shop.example": [] } } }), calls) })
    expect(String(calls[0].init.body)).toBe("key=k-ll&type=email_address&query=a%40example.com")
    expect(pub.ok && pub.entities.map((e) => e.value)).toEqual(["example-forum.com", "shop.example"])
    expect(pub.ok && pub.messages.join(" ")).toMatch(/public key/)
    const priv = parseLeakLookup({ error: "false", message: { "example-forum.com": [{ username: "acme_a", email_address: "a@example.com", password: "PLAINTEXT-PW", salt: "SALTY", ipaddress: "198.51.100.9" }] } }, "a@example.com", 10)
    const dump = JSON.stringify(priv)
    expect(dump).not.toContain("PLAINTEXT-PW")
    expect(dump).not.toContain("SALTY")
    expect(priv.ok && priv.entities[0].related!.map((x) => x.value)).toEqual(["acme_a", "198.51.100.9"])
    const bad = parseLeakLookup({ error: "true", message: "INVALID API KEY" }, "x", 10)
    expect(bad.ok ? "" : bad.error).toBe("key_rejected")
    const lim = parseLeakLookup({ error: "true", message: "REQUEST LIMIT REACHED" }, "x", 10)
    expect(lim.ok ? "" : lim.error).toBe("rate_limited")
  })
  it("IntelX: search → poll → terminate on the configured instance; document refs only", async () => {
    process.env.INTELX_API_KEY = "k-ix"
    process.env.INTELX_API_URL = "https://2.intelx.io/"
    const calls: Call[] = []
    let polls = 0
    const f = fakeFetch((url) => {
      if (url.endsWith("/intelligent/search")) return { body: { id: "search-1", status: 0 } }
      if (url.includes("/intelligent/search/result")) {
        polls++
        return polls === 1
          ? { body: { status: 3, records: [] } }
          : { body: { status: 1, records: [{ systemid: "11111111-2222-3333-4444-555555555555", name: "paste: example.com dump", bucketh: "Pastes", mediah: "Paste Document", date: "2024-01-02T00:00:00Z" }] } }
      }
      return { body: {} }
    }, calls)
    const r = await runTransform("sd.IntelXSearch", { type: "domain", value: "example.com" }, { fetchImpl: f, sleep: async () => {} })
    expect(calls[0].url).toBe("https://2.intelx.io/intelligent/search")
    expect((calls[0].init.headers as Record<string, string>)["x-key"]).toBe("k-ix")
    expect(calls.some((c) => c.url.includes("/intelligent/search/terminate?id=search-1"))).toBe(true)
    expect(r.ok && r.entities[0]).toMatchObject({ type: "document", value: "intelx:11111111-2222-3333-4444-555555555555", props: { bucket: "Pastes", intelx_url: "https://intelx.io/?did=11111111-2222-3333-4444-555555555555" } })
    const rej = await runTransform("sd.IntelXSearch", { type: "domain", value: "example.com" }, { fetchImpl: fakeFetch(() => ({ status: 401, body: "" })), sleep: async () => {} })
    expect(rej.ok ? "" : rej.error).toBe("key_rejected")
  })
  it("free HIBP catalog + XposedOrNot need no key", async () => {
    const cat = await runTransform("sd.DomainToBreachCatalogHIBP", { type: "domain", value: "adobe.com" }, { fetchImpl: fakeFetch(() => ({ body: [{ Name: "Adobe", Title: "Adobe", Domain: "adobe.com" }] })) })
    expect(cat.ok && cat.entities[0].value).toBe("Adobe")
    const x = await runTransform("sd.EmailToBreachesXposedOrNot", { type: "email", value: "a@example.com" }, { fetchImpl: fakeFetch(() => ({ status: 404, body: { Error: "Not found" } })) })
    expect(x.ok && x.entities).toEqual([])
    expect(getTransform("sd.EmailToBreachesXposedOrNot")!.requires).toBeUndefined()
  })
})
