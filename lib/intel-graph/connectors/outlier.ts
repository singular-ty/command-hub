/**
 * AXIOS outlier transforms — the pivots that find what ordinary DNS/WHOIS misses:
 *   certificate records (crt.sh → Cert Spotter fallback), passive-DNS history (Mnemonic free; SecurityTrails,
 *   VirusTotal, CIRCL keyed), favicon hash (computed locally, Shodan-compatible MurmurHash3) → Shodan / FOFA
 *   hosts sharing it (keyed), and RDAP registration data (free) for the timeline.
 * Every transform hits a real backend or returns needs_key before any call. No canned output.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash } from "crypto"
import type { TransformCtx, TransformDef, TransformEntity, TransformOutput } from "../transforms"
import { defaultResolver, isFakeIp } from "../doh"
import { asArr, connectorEnv, httpJson, isHost, isIp, isNonPublicIp, str, UA, upstreamFailure, type HttpResult } from "./common"

type Ok = Extract<TransformOutput, { ok: true }>
const lim = (ctx: TransformCtx, d = 50) => Math.max(1, Math.min(ctx.limit ?? d, 500))
const iso = (v: unknown): string => {
  const s = str(v)
  if (!s || /^\d{1,8}$/.test(s)) return ""
  const n = Number(s)
  const d = /^\d{9,13}$/.test(s) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(" ", "T") + "Z")
  return Number.isNaN(d.getTime()) ? "" : d.toISOString()
}
function hostIn(input: { type: string; value: string }): string | null {
  let v = input.value.trim().toLowerCase()
  if (input.type === "url") {
    try {
      v = new URL(input.value).hostname.toLowerCase()
    } catch {
      return null
    }
  }
  if (input.type === "email") v = v.split("@")[1] || ""
  v = v.replace(/\.+$/, "")
  return isHost(v) ? v : null
}
const shortIssuer = (dn: string) => (dn.match(/CN=([^,]+)/)?.[1] || dn.match(/O=([^,]+)/)?.[1] || dn).trim()

// ─── Certificate records ──────────────────────────────────────────────────────────────────────────────────────
export interface CertRecord {
  key: string
  source: "crt.sh" | "Cert Spotter"
  commonName: string
  names: string[]
  issuer: string
  notBefore: string
  notAfter: string
  serial?: string
  sha256?: string
  url?: string
}
export function parseCrtSh(body: unknown): CertRecord[] {
  const seen = new Map<string, CertRecord>()
  for (const r of asArr(body) as Array<Record<string, unknown>>) {
    const serial = str(r.serial_number).toLowerCase()
    const id = str(r.id)
    if (!serial && !id) continue
    const key = serial ? `serial:${serial}` : `crtsh:${id}`
    const names = str(r.name_value).split(/\n+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    const prev = seen.get(key)
    if (prev) {
      // precertificate + leaf share a serial: one record
      prev.names = [...new Set([...prev.names, ...names])]
      continue
    }
    seen.set(key, { key, source: "crt.sh", commonName: str(r.common_name).toLowerCase(), names, issuer: str(r.issuer_name), notBefore: iso(r.not_before), notAfter: iso(r.not_after), serial: serial || undefined, url: id ? `https://crt.sh/?id=${id}` : undefined })
  }
  return [...seen.values()].sort((a, b) => b.notBefore.localeCompare(a.notBefore))
}
export function parseCertSpotter(body: unknown): CertRecord[] {
  return (asArr(body) as Array<Record<string, unknown>>)
    .map((r) => {
      const sha = str(r.cert_sha256).toLowerCase() || str(r.tbs_sha256).toLowerCase()
      const names = asArr(r.dns_names).map((x) => str(x).toLowerCase()).filter(Boolean)
      const iss = (r.issuer || {}) as Record<string, unknown>
      return { key: `sha256:${sha}`, source: "Cert Spotter" as const, commonName: names[0] || "", names, issuer: str(iss.name) || str(iss.friendly_name), notBefore: iso(r.not_before), notAfter: iso(r.not_after), sha256: sha, url: sha ? `https://crt.sh/?q=${sha}` : undefined }
    })
    .filter((r) => r.sha256)
    .sort((a, b) => b.notBefore.localeCompare(a.notBefore))
}
export function certEntities(certs: CertRecord[], limit: number): TransformEntity[] {
  return certs.slice(0, limit).map((c) => {
    const names = [...new Set(c.names.map((n) => n.replace(/^\*\./, "")))].filter(isHost)
    return {
      type: "certificate",
      value: c.key,
      label: `${c.commonName || names[0] || c.key} · ${shortIssuer(c.issuer)} · ${c.notBefore.slice(0, 10)}`,
      link: `certificate (${c.source})`,
      props: {
        issuer: c.issuer,
        not_before: c.notBefore,
        not_after: c.notAfter,
        ...(c.serial ? { serial: c.serial } : {}),
        ...(c.sha256 ? { cert_sha256: c.sha256 } : {}),
        names: c.names.slice(0, 40).join(", "),
        ...(c.url ? { ct_url: c.url } : {}),
        source: c.source,
      },
      related: names.slice(0, 20).map((n) => ({ type: "domain" as const, value: n, link: "name on certificate" })),
    }
  })
}
async function certSpotter(h: string, ctx: TransformCtx): Promise<HttpResult> {
  const key = connectorEnv("CERTSPOTTER_API_KEY")
  return httpJson(ctx, `https://api.certspotter.com/v1/issuances?domain=${encodeURIComponent(h)}&include_subdomains=true&expand=dns_names&expand=issuer`, key ? { headers: { authorization: `Bearer ${key}` } } : {})
}

// ─── Passive DNS ──────────────────────────────────────────────────────────────────────────────────────────────
export interface PdnsRow {
  rrname: string
  rrtype: string
  rdata: string
  first?: string
  last?: string
  count?: string
}
export function parseMnemonic(body: unknown): PdnsRow[] {
  const d = asArr(((body || {}) as Record<string, unknown>).data) as Array<Record<string, unknown>>
  return d.map((r) => {
    const fs = Number(r.firstSeenTimestamp) > 0 ? r.firstSeenTimestamp : r.createdTimestamp
    const ls = Number(r.lastSeenTimestamp) > 0 ? r.lastSeenTimestamp : r.lastUpdatedTimestamp
    return { rrname: str(r.query).toLowerCase(), rrtype: str(r.rrtype).toLowerCase(), rdata: str(r.answer).toLowerCase().replace(/\.$/, ""), first: iso(fs), last: iso(ls), count: str(r.times) }
  })
}
export function parseSecurityTrails(body: unknown, domain: string): PdnsRow[] {
  const out: PdnsRow[] = []
  for (const r of asArr(((body || {}) as Record<string, unknown>).records) as Array<Record<string, unknown>>) {
    for (const v of asArr(r.values) as Array<Record<string, unknown>>) {
      const ip = str(v.ip)
      if (ip) out.push({ rrname: domain, rrtype: "a", rdata: ip, first: iso(r.first_seen), last: iso(r.last_seen) })
    }
  }
  return out
}
export function parseVirusTotal(body: unknown): PdnsRow[] {
  return (asArr(((body || {}) as Record<string, unknown>).data) as Array<Record<string, unknown>>).map((r) => {
    const a = (r.attributes || {}) as Record<string, unknown>
    return { rrname: str(a.host_name).toLowerCase(), rrtype: "a", rdata: str(a.ip_address), last: iso(a.date) }
  })
}
export function parseCircl(text: string): PdnsRow[] {
  const out: PdnsRow[] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as Record<string, unknown>
      out.push({ rrname: str(r.rrname).toLowerCase().replace(/\.$/, ""), rrtype: str(r.rrtype).toLowerCase(), rdata: str(r.rdata).toLowerCase().replace(/\.$/, ""), first: iso(r.time_first), last: iso(r.time_last), count: str(r.count) })
    } catch {
      /* skip non-JSON line */
    }
  }
  return out
}
/** Rows → entities from the input's point of view, merged per counterpart (earliest first / latest last). */
export function pdnsEntities(rows: PdnsRow[], input: { type: string; value: string }, provider: string, limit: number): Ok {
  const q = input.value.trim().toLowerCase()
  const agg = new Map<string, TransformEntity & { linkProps: Record<string, string> }>()
  for (const r of rows) {
    let type: "ip" | "domain"
    let value: string
    if (input.type === "ip") {
      if (r.rdata !== q || !isHost(r.rrname)) continue
      type = "domain"
      value = r.rrname
    } else if ((r.rrtype === "a" || r.rrtype === "aaaa") && isIp(r.rdata)) {
      type = "ip"
      value = r.rdata
    } else if (["cname", "mx", "ns"].includes(r.rrtype) && isHost(r.rdata)) {
      type = "domain"
      value = r.rdata
    } else continue
    const k = `${type}:${value}`
    const prev = agg.get(k)
    if (prev) {
      const lp = prev.linkProps
      if (r.first && (!lp.first_seen || r.first < lp.first_seen)) lp.first_seen = r.first
      if (r.last && (!lp.last_seen || r.last > lp.last_seen)) lp.last_seen = r.last
      continue
    }
    if (agg.size >= limit) continue
    agg.set(k, {
      type,
      value,
      link: input.type === "ip" ? `resolved here (pDNS ${provider})` : `${r.rrtype.toUpperCase()} history (pDNS ${provider})`,
      linkProps: { rrtype: r.rrtype, ...(r.first ? { first_seen: r.first } : {}), ...(r.last ? { last_seen: r.last } : {}), ...(r.count ? { observations: r.count } : {}), source: provider },
      props: { pdns_source: provider },
    })
  }
  const ents = [...agg.values()]
  return { ok: true, entities: ents, messages: ents.length ? [] : [`${provider}: no passive-DNS history for ${q}`] }
}
function pdnsInput(input: { type: string; value: string }): { kind: "domain" | "ip"; q: string } | { error: TransformOutput } {
  if (input.type === "ip") {
    const ip = input.value.trim().toLowerCase()
    if (!isIp(ip)) return { error: { ok: false, error: "not_an_ip" } }
    if (isNonPublicIp(ip)) return { error: { ok: false, error: "non_public_ip", detail: "Private/loopback/reserved IPs are never sent to third parties." } }
    return { kind: "ip", q: ip }
  }
  const h = hostIn(input)
  return h ? { kind: "domain", q: h } : { error: { ok: false, error: "not_a_hostname" } }
}

// ─── Favicon hash ─────────────────────────────────────────────────────────────────────────────────────────────
/** MurmurHash3 x86_32, seed 0, returned SIGNED — identical to Python mmh3.hash() used by Shodan/FOFA. */
export function murmur3(data: Buffer, seed = 0): number {
  let h = seed >>> 0
  const c1 = 0xcc9e2d51
  const c2 = 0x1b873593
  const n = data.length
  const blocks = n & ~3
  for (let i = 0; i < blocks; i += 4) {
    let k = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
    k = Math.imul(k, c1)
    k = (k << 15) | (k >>> 17)
    k = Math.imul(k, c2)
    h ^= k
    h = (h << 13) | (h >>> 19)
    h = (Math.imul(h, 5) + 0xe6546b64) | 0
  }
  let k = 0
  switch (n & 3) {
    case 3:
      k ^= data[blocks + 2] << 16
    // falls through
    case 2:
      k ^= data[blocks + 1] << 8
    // falls through
    case 1:
      k ^= data[blocks]
      k = Math.imul(k, c1)
      k = (k << 15) | (k >>> 17)
      k = Math.imul(k, c2)
      h ^= k
  }
  h ^= n
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h | 0
}
/** Python base64.encodebytes(): 76-char lines, each terminated by "\n". */
export function base64Lines(buf: Buffer): string {
  const b = buf.toString("base64")
  let out = ""
  for (let i = 0; i < b.length; i += 76) out += b.slice(i, i + 76) + "\n"
  return out
}
export function faviconHashes(buf: Buffer): { mmh3: number; md5: string; sha256: string } {
  return { mmh3: murmur3(Buffer.from(base64Lines(buf), "latin1")), md5: createHash("md5").update(buf).digest("hex"), sha256: createHash("sha256").update(buf).digest("hex") }
}
export function iconHrefs(html: string, base: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0]
    const rel = tag.match(/\brel\s*=\s*["']?([^"'>]+)/i)?.[1]?.toLowerCase() || ""
    if (!/\b(icon|shortcut icon|apple-touch-icon|mask-icon)\b/.test(rel)) continue
    const href = tag.match(/\bhref\s*=\s*["']?([^"'\s>]+)/i)?.[1]
    if (!href || href.startsWith("data:")) continue
    try {
      out.push(new URL(href, base).toString())
    } catch {
      /* bad href */
    }
  }
  return out
}
const MAX_ICON = 1024 * 1024
/** Refuse hosts that resolve (via DoH) to non-public or fake-proxy addresses — no SSRF into private ranges. */
async function publicHost(h: string, ctx: TransformCtx): Promise<string | null> {
  if (isIp(h)) return isNonPublicIp(h) ? `${h} is not a public address` : null
  const r = ctx.resolver ?? defaultResolver(ctx.fetchImpl).resolver
  let ips: string[] = []
  try {
    ips = await r.resolve4(h)
  } catch (e) {
    return `could not resolve ${h}: ${(e as Error).message}`.slice(0, 200)
  }
  if (!ips.length) return `${h} has no A records`
  const bad = ips.find((ip) => isNonPublicIp(ip) || isFakeIp(ip))
  return bad ? `${h} resolves to non-public ${bad} — refused` : null
}
async function fetchBytes(url: string, ctx: TransformCtx, max: number): Promise<{ ok: true; buf: Buffer; type: string; url: string } | { ok: false; status: number; error: string }> {
  const f = ctx.fetchImpl ?? fetch
  let cur = url
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(cur)
    if (u.protocol !== "https:" && u.protocol !== "http:") return { ok: false, status: 0, error: "unsupported scheme" }
    const refuse = await publicHost(u.hostname, ctx)
    if (refuse) return { ok: false, status: 0, error: refuse }
    let res: Response
    try {
      res = await f(cur, { redirect: "manual", headers: { "user-agent": UA, accept: "image/*,text/html;q=0.8,*/*;q=0.5" }, signal: AbortSignal.timeout(ctx.timeoutMs ?? 15_000) })
    } catch (e) {
      return { ok: false, status: 0, error: `unreachable: ${(e as Error).message}`.slice(0, 200) }
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      cur = new URL(res.headers.get("location")!, cur).toString()
      continue
    }
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}` }
    const len = Number(res.headers.get("content-length") || 0)
    if (len > max) return { ok: false, status: res.status, error: "too large" }
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > max) return { ok: false, status: res.status, error: "too large" }
    return { ok: true, buf, type: res.headers.get("content-type") || "", url: cur }
  }
  return { ok: false, status: 0, error: "too many redirects" }
}
const fpValue = (n: number) => `favicon-mmh3:${n}`
function mmh3Of(input: { type: string; value: string }): number | null {
  const m = input.value.trim().match(/^(?:favicon-)?(?:mmh3:)?(-?\d{1,11})$/i)
  if (!m) return null
  const n = Number(m[1])
  return Number.isInteger(n) && n >= -2147483648 && n <= 2147483647 ? n : null
}
export function parseShodanFaviconSearch(body: unknown, limit: number): Ok {
  const j = (body || {}) as Record<string, unknown>
  const ents: TransformEntity[] = []
  const seen = new Set<string>()
  for (const m of asArr(j.matches) as Array<Record<string, unknown>>) {
    const ip = str(m.ip_str)
    if (!ip || seen.has(ip) || ents.length >= limit) continue
    seen.add(ip)
    const loc = (m.location || {}) as Record<string, unknown>
    ents.push({
      type: "ip",
      value: ip,
      link: "serves same favicon (Shodan)",
      linkProps: { port: str(m.port), source: "Shodan" },
      props: { org: str(m.org), country: str(loc.country_name) },
      related: asArr(m.hostnames).map(str).filter(isHost).slice(0, 10).map((h) => ({ type: "domain" as const, value: h, link: "hostname (Shodan)" })),
    })
  }
  return { ok: true, entities: ents, messages: [`Shodan: ${str(j.total) || ents.length} host(s) share this favicon${ents.length < Number(j.total || 0) ? `; showing ${ents.length}` : ""}`] }
}
export function parseFofa(body: unknown, limit: number): TransformOutput {
  const j = (body || {}) as Record<string, unknown>
  if (j.error === true || str(j.error) === "true") {
    const m = str(j.errmsg)
    if (/-700|401|key|auth|account invalid|账号|无效/i.test(m)) return { ok: false, error: "key_rejected", detail: `FOFA: ${m}` }
    if (/820031|F点|余额|credit|coin|insufficient/i.test(m)) return { ok: false, error: "no_credits", detail: `FOFA: ${m}` }
    return { ok: false, error: "upstream_error", detail: `FOFA: ${m}`.slice(0, 300) }
  }
  const ents: TransformEntity[] = []
  const seen = new Set<string>()
  for (const row of asArr(j.results) as unknown[][]) {
    const [ip, port, host, domain, title] = asArr(row).map(str)
    if (!ip || !isIp(ip) || seen.has(`${ip}:${port}`) || ents.length >= limit) continue
    seen.add(`${ip}:${port}`)
    const hn = (host || "").replace(/^https?:\/\//, "").replace(/:\d+$/, "").toLowerCase()
    ents.push({
      type: "ip",
      value: ip,
      link: "serves same favicon (FOFA)",
      linkProps: { port, source: "FOFA", ...(title ? { title: title.slice(0, 200) } : {}) },
      related: [...new Set([hn, (domain || "").toLowerCase()])].filter((x) => x && isHost(x)).map((h) => ({ type: "domain" as const, value: h, link: "host (FOFA)" })),
    })
  }
  return { ok: true, entities: ents, messages: [`FOFA: ${str(j.size) || ents.length} result(s)`] }
}

// ─── RDAP ─────────────────────────────────────────────────────────────────────────────────────────────────────
function vcardFn(e: Record<string, unknown>): string {
  const card = asArr((e.vcardArray as unknown[] | undefined)?.[1]) as unknown[][]
  const fn = card.find((x) => Array.isArray(x) && x[0] === "fn")
  return fn ? str(fn[3]) : ""
}
export function parseRdap(body: unknown, kind: "domain" | "ip"): Ok {
  const j = (body || {}) as Record<string, unknown>
  const props: Record<string, string> = {}
  for (const e of asArr(j.events) as Array<Record<string, unknown>>) {
    const a = str(e.eventAction).toLowerCase()
    const d = iso(e.eventDate)
    if (!d) continue
    if (a === "registration") props.rdap_registered = d
    else if (a === "expiration") props.rdap_expires = d
    else if (a === "last changed") props.rdap_last_changed = d
  }
  const status = asArr(j.status).map(str).filter(Boolean)
  if (status.length) props.rdap_status = status.join(", ")
  const ents: TransformEntity[] = []
  for (const e of asArr(j.entities) as Array<Record<string, unknown>>) {
    const roles = asArr(e.roles).map(str)
    const name = vcardFn(e)
    if (!name || /redacted|privacy|data protected/i.test(name)) continue
    if (roles.includes("registrar")) ents.push({ type: "organization", value: name, link: "registrar (RDAP)", props: { iana_id: str(((asArr(e.publicIds)[0] || {}) as Record<string, unknown>).identifier) } })
    else if (roles.some((r) => r === "registrant" || r === "administrative")) ents.push({ type: "organization", value: name, link: `${roles.join("/")} (RDAP)` })
  }
  if (kind === "domain") for (const ns of asArr(j.nameservers) as Array<Record<string, unknown>>) {
    const h = str(ns.ldhName).toLowerCase().replace(/\.$/, "")
    if (isHost(h)) ents.push({ type: "domain", value: h, link: "nameserver (RDAP)" })
  } else {
    if (str(j.name)) props.rdap_network = str(j.name)
    const c = (asArr(j.cidr0_cidrs) as Array<Record<string, unknown>>).map((x) => `${str(x.v4prefix || x.v6prefix)}/${str(x.length)}`).filter((x) => x !== "/")
    if (c.length) props.rdap_cidr = c.join(", ")
    else if (str(j.startAddress)) props.rdap_range = `${str(j.startAddress)} – ${str(j.endAddress)}`
  }
  return { ok: true, entities: ents, inputProps: props, messages: Object.keys(props).length || ents.length ? [] : ["RDAP returned no registration data"] }
}

/** SecurityTrails /v1/ping — free key check (does not count against the query quota). */
export async function probeSecurityTrails(ctx: TransformCtx = {}): Promise<{ ok: boolean; detail: string }> {
  const key = connectorEnv("SECURITYTRAILS_API_KEY")
  if (!key) return { ok: false, detail: "needs key: SECURITYTRAILS_API_KEY" }
  const r = await httpJson(ctx, "https://api.securitytrails.com/v1/ping", { headers: { APIKEY: key } })
  if (r.ok) return { ok: true, detail: "SecurityTrails key accepted" }
  const f = upstreamFailure("SecurityTrails", r)
  return { ok: false, detail: f.ok ? "unexpected" : f.detail || f.error }
}

// ─── Transform registry entries ───────────────────────────────────────────────────────────────────────────────
export const OUTLIER_TRANSFORMS: TransformDef[] = [
  {
    id: "sd.DomainToCertificates",
    name: "Domain → certificate records (crt.sh → Cert Spotter)",
    description: "Full CT certificate records (issuer, validity, serial/SHA-256, SAN names) for the domain and its subdomains. crt.sh first; Cert Spotter when crt.sh is down.",
    inputTypes: ["domain", "url", "email"],
    outputTypes: ["certificate", "domain"],
    kind: "passive-network",
    cost: "free",
    provider: "crt.sh / Cert Spotter",
    async run(input, ctx) {
      const h = hostIn(input)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const r = await httpJson(ctx, `https://crt.sh/?q=${encodeURIComponent("%." + h)}&output=json`, {}, 30_000)
      if (r.ok && Array.isArray(r.json)) {
        const certs = parseCrtSh(r.json)
        return { ok: true, entities: certEntities(certs, lim(ctx)), messages: [`crt.sh: ${certs.length} certificate(s)${certs.length > lim(ctx) ? `; showing newest ${lim(ctx)}` : ""}`] }
      }
      const why = r.ok ? "non-JSON response" : r.error
      const cs = await certSpotter(h, ctx)
      if (!cs.ok) {
        const f = upstreamFailure("Cert Spotter", cs)
        return f.ok ? f : { ...f, detail: `crt.sh failed (${why}); ${f.detail || f.error}` }
      }
      const certs = parseCertSpotter(cs.json)
      return { ok: true, entities: certEntities(certs, lim(ctx)), messages: [`crt.sh unavailable (${why}) — served by Cert Spotter: ${certs.length} issuance(s) (first page)`] }
    },
  },
  {
    id: "sd.DomainToCertificatesCertSpotter",
    name: "Domain → certificate records (Cert Spotter)",
    description: "SSLMate Cert Spotter issuances API. Free without a key (rate-limited); CERTSPOTTER_API_KEY raises the quota.",
    inputTypes: ["domain", "url", "email"],
    outputTypes: ["certificate", "domain"],
    kind: "passive-network",
    cost: "free",
    provider: "Cert Spotter",
    async run(input, ctx) {
      const h = hostIn(input)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const r = await certSpotter(h, ctx)
      if (!r.ok) return upstreamFailure("Cert Spotter", r)
      const certs = parseCertSpotter(r.json)
      return { ok: true, entities: certEntities(certs, lim(ctx)), messages: [`Cert Spotter: ${certs.length} issuance(s) (first page)`] }
    },
  },
  {
    id: "sd.PassiveDNSMnemonic",
    name: "Passive DNS history (Mnemonic, free)",
    description: "mnemonic PassiveDNS: historical resolutions with first/last seen for a domain (A/AAAA/CNAME/MX/NS) or an IP (domains that pointed at it).",
    inputTypes: ["domain", "ip"],
    outputTypes: ["ip", "domain"],
    kind: "passive-network",
    cost: "free",
    provider: "mnemonic",
    async run(input, ctx) {
      const q = pdnsInput(input)
      if ("error" in q) return q.error
      const r = await httpJson(ctx, `https://api.mnemonic.no/pdns/v3/${encodeURIComponent(q.q)}?limit=${Math.min(lim(ctx, 100) * 3, 1000)}`)
      if (!r.ok) return upstreamFailure("mnemonic PassiveDNS", r)
      return pdnsEntities(parseMnemonic(r.json), input, "mnemonic", lim(ctx, 100))
    },
  },
  {
    id: "sd.PassiveDNSSecurityTrails",
    name: "Passive DNS A history (SecurityTrails)",
    description: "SecurityTrails historical A records with first/last seen per IP.",
    inputTypes: ["domain"],
    outputTypes: ["ip"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "SecurityTrails",
    requires: ["SECURITYTRAILS_API_KEY"],
    async run(input, ctx) {
      const q = pdnsInput(input)
      if ("error" in q) return q.error
      const r = await httpJson(ctx, `https://api.securitytrails.com/v1/history/${encodeURIComponent(q.q)}/dns/a`, { headers: { APIKEY: connectorEnv("SECURITYTRAILS_API_KEY") || "" } })
      if (!r.ok) return upstreamFailure("SecurityTrails", r)
      return pdnsEntities(parseSecurityTrails(r.json, q.q), input, "SecurityTrails", lim(ctx, 100))
    },
  },
  {
    id: "sd.PassiveDNSVirusTotal",
    name: "Passive DNS resolutions (VirusTotal)",
    description: "VirusTotal v3 resolutions for a domain or IP (last resolution date per pair).",
    inputTypes: ["domain", "ip"],
    outputTypes: ["ip", "domain"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "VirusTotal",
    requires: ["VIRUSTOTAL_API_KEY"],
    async run(input, ctx) {
      const q = pdnsInput(input)
      if ("error" in q) return q.error
      const path = q.kind === "ip" ? `ip_addresses/${encodeURIComponent(q.q)}` : `domains/${encodeURIComponent(q.q)}`
      const r = await httpJson(ctx, `https://www.virustotal.com/api/v3/${path}/resolutions?limit=40`, { headers: { "x-apikey": connectorEnv("VIRUSTOTAL_API_KEY") || "" } })
      if (!r.ok) return upstreamFailure("VirusTotal", r)
      return pdnsEntities(parseVirusTotal(r.json), input, "VirusTotal", lim(ctx, 100))
    },
  },
  {
    id: "sd.PassiveDNSCIRCL",
    name: "Passive DNS history (CIRCL)",
    description: "CIRCL Passive DNS (COF format) with first/last seen and counts. Access is granted by CIRCL on request.",
    inputTypes: ["domain", "ip"],
    outputTypes: ["ip", "domain"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "CIRCL",
    requires: ["CIRCL_PDNS_USER", "CIRCL_PDNS_PASSWORD"],
    async run(input, ctx) {
      const q = pdnsInput(input)
      if ("error" in q) return q.error
      const auth = Buffer.from(`${connectorEnv("CIRCL_PDNS_USER")}:${connectorEnv("CIRCL_PDNS_PASSWORD")}`).toString("base64")
      const r = await httpJson(ctx, `https://www.circl.lu/pdns/query/${encodeURIComponent(q.q)}`, { headers: { authorization: `Basic ${auth}`, accept: "application/x-ndjson, application/json" } })
      // COF is newline-delimited JSON, so JSON.parse of the whole body fails — use the raw text.
      if (!r.ok) return upstreamFailure("CIRCL pDNS", r)
      return pdnsEntities(parseCircl(r.text), input, "CIRCL", lim(ctx, 100))
    },
  },
  {
    id: "sd.DomainToFaviconHash",
    name: "Domain → favicon hash (computed locally)",
    description: "Fetches the site's favicon (HTML <link rel=icon> or /favicon.ico) with a DIRECT request to the target, then computes the Shodan/FOFA MurmurHash3 plus MD5/SHA-256 locally. Refuses hosts that resolve to private ranges.",
    inputTypes: ["domain", "url"],
    outputTypes: ["fingerprint"],
    kind: "passive-network",
    cost: "free",
    provider: "target web server",
    async run(input, ctx) {
      const h = hostIn(input)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const base = input.type === "url" ? new URL(input.value).origin + "/" : `https://${h}/`
      const candidates: string[] = []
      const page = await fetchBytes(base, ctx, 512 * 1024)
      if (!page.ok && page.status === 0 && /refused|not a public|no A records|could not resolve/.test(page.error)) return { ok: false, error: "non_public_or_unresolvable", detail: page.error }
      if (page.ok && /html/i.test(page.type)) candidates.push(...iconHrefs(page.buf.toString("utf8"), page.url))
      candidates.push(new URL("/favicon.ico", page.ok ? page.url : base).toString())
      const tried: string[] = []
      for (const c of [...new Set(candidates)].slice(0, 4)) {
        const r = await fetchBytes(c, ctx, MAX_ICON)
        if (!r.ok) {
          tried.push(`${c}: ${r.error}`)
          continue
        }
        if (!r.buf.length || /text\/html/i.test(r.type)) {
          tried.push(`${c}: not an image`)
          continue
        }
        const hs = faviconHashes(r.buf)
        return {
          ok: true,
          entities: [{ type: "fingerprint", value: fpValue(hs.mmh3), label: `favicon mmh3 ${hs.mmh3}`, link: "serves favicon", props: { mmh3: String(hs.mmh3), md5: hs.md5, sha256: hs.sha256, favicon_url: r.url, bytes: String(r.buf.length), content_type: r.type, shodan_query: `http.favicon.hash:${hs.mmh3}`, fofa_query: `icon_hash="${hs.mmh3}"` } }],
          inputProps: { favicon_mmh3: String(hs.mmh3) },
          messages: [],
        }
      }
      return { ok: false, error: "no_favicon", detail: tried.join("; ").slice(0, 300) || (page.ok ? "no icon found" : page.error) }
    },
  },
  {
    id: "sd.FaviconToShodanHosts",
    name: "Favicon hash → hosts (Shodan search)",
    description: "Shodan search http.favicon.hash:<mmh3> — other hosts serving the same favicon (origin servers behind CDNs, phishing kits, shared panels). Uses query credits.",
    inputTypes: ["fingerprint"],
    outputTypes: ["ip", "domain"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Shodan",
    requires: ["SHODAN_API_KEY"],
    async run(input, ctx) {
      const n = mmh3Of(input)
      if (n === null) return { ok: false, error: "not_a_favicon_hash" }
      const r = await httpJson(ctx, `https://api.shodan.io/shodan/host/search?key=${encodeURIComponent(connectorEnv("SHODAN_API_KEY") || "")}&query=${encodeURIComponent(`http.favicon.hash:${n}`)}&minify=true`, {}, 40_000)
      if (!r.ok) return upstreamFailure("Shodan", r)
      return parseShodanFaviconSearch(r.json, lim(ctx))
    },
  },
  {
    id: "sd.FaviconToFOFAHosts",
    name: "Favicon hash → hosts (FOFA)",
    description: 'FOFA search icon_hash="<mmh3>" — hosts serving the same favicon. Uses FOFA query quota.',
    inputTypes: ["fingerprint"],
    outputTypes: ["ip", "domain"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "FOFA",
    requires: ["FOFA_API_KEY"],
    async run(input, ctx) {
      const n = mmh3Of(input)
      if (n === null) return { ok: false, error: "not_a_favicon_hash" }
      const qb = Buffer.from(`icon_hash="${n}"`).toString("base64")
      const r = await httpJson(ctx, `https://fofa.info/api/v1/search/all?key=${encodeURIComponent(connectorEnv("FOFA_API_KEY") || "")}&qbase64=${encodeURIComponent(qb)}&fields=ip,port,host,domain,title&size=${lim(ctx)}`, {}, 40_000)
      if (!r.ok) return upstreamFailure("FOFA", r)
      return parseFofa(r.json, lim(ctx))
    },
  },
  {
    id: "sd.ToRDAP",
    name: "Domain / IP → RDAP registration (free)",
    description: "RDAP (the WHOIS successor) via rdap.org bootstrap: registration / expiry / last-changed dates, status, registrar, nameservers; for IPs the network name and CIDR.",
    inputTypes: ["domain", "ip"],
    outputTypes: ["organization", "domain"],
    kind: "passive-network",
    cost: "free",
    provider: "RDAP (rdap.org)",
    async run(input, ctx) {
      const q = pdnsInput(input)
      if ("error" in q) return q.error
      const r = await httpJson(ctx, `https://rdap.org/${q.kind}/${encodeURIComponent(q.q)}`, { headers: { accept: "application/rdap+json, application/json" } })
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: [`RDAP: no record for ${q.q}`] }
      if (!r.ok) return upstreamFailure("RDAP", r)
      return parseRdap(r.json, q.kind)
    },
  },
]
