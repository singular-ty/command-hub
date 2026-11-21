/**
 * Shodan connector: InternetDB (free, keyless) + Shodan API host & DNS (SHODAN_API_KEY).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransformCtx, TransformDef, TransformEntity, TransformOutput } from "../transforms"
import { asArr, connectorEnv, httpJson, isHost, isIp, isNonPublicIp, str, upstreamFailure } from "./common"

const API = "https://api.shodan.io"

function cpeToTech(cpe: string): { value: string; label: string } {
  // cpe:/a:apache:http_server:2.4.49  or cpe:2.3:a:vendor:product:version:...
  const parts = cpe.replace(/^cpe:(2\.3:|\/)/, "").split(":")
  const [, vendor, product, version] = parts
  const name = [vendor, product].filter(Boolean).join(" ").replace(/_/g, " ")
  const v = version && version !== "*" && version !== "-" ? version : ""
  const label = `${name}${v ? " " + v : ""}`.trim() || cpe
  return { value: label, label }
}

export function parseInternetDb(ip: string, body: unknown): Extract<TransformOutput, { ok: true }> {
  const j = (body || {}) as Record<string, unknown>
  const ents: TransformEntity[] = []
  for (const h of asArr(j.hostnames).map(str)) if (isHost(h)) ents.push({ type: "domain", value: h, link: "hostname (InternetDB)" })
  for (const c of asArr(j.cpes).map(str)) if (c) {
    const t = cpeToTech(c)
    ents.push({ type: "technology", value: t.value, label: t.label, link: "runs (InternetDB)", props: { cpe: c } })
  }
  for (const v of asArr(j.vulns).map(str)) if (/^CVE-\d{4}-\d+$/i.test(v)) ents.push({ type: "vulnerability", value: v.toUpperCase(), link: "unverified vuln (InternetDB)", props: { source: "Shodan InternetDB", verified: "no — banner/version inference" } })
  const ports = asArr(j.ports).map(str).filter(Boolean)
  const tags = asArr(j.tags).map(str).filter(Boolean)
  return {
    ok: true,
    entities: ents,
    inputProps: { ...(ports.length ? { open_ports: ports.join(",") } : {}), ...(tags.length ? { shodan_tags: tags.join(",") } : {}), internetdb_checked: new Date().toISOString().slice(0, 10) },
    messages: ents.length || ports.length ? [] : [`InternetDB has no data for ${ip}`],
  }
}

export function parseShodanHost(ip: string, body: unknown, limit: number): Extract<TransformOutput, { ok: true }> {
  const j = (body || {}) as Record<string, unknown>
  const ents: TransformEntity[] = []
  const seen = new Set<string>()
  const add = (e: TransformEntity) => {
    const k = `${e.type}:${e.value.toLowerCase()}`
    if (seen.has(k) || ents.length >= limit) return
    seen.add(k)
    ents.push(e)
  }
  const org = str(j.org) || str(j.isp)
  if (org) add({ type: "organization", value: org, link: "announced by", props: { asn: str(j.asn), isp: str(j.isp) } })
  for (const h of asArr(j.hostnames).map(str)) if (isHost(h)) add({ type: "domain", value: h, link: "hostname (Shodan)" })
  for (const d of asArr(j.domains).map(str)) if (isHost(d)) add({ type: "domain", value: d, link: "domain (Shodan)" })
  const place = [str(j.city), str(j.region_code), str(j.country_name)].filter(Boolean).join(", ")
  if (place) add({ type: "location", value: place, link: "geolocated (Shodan)", props: { lat: str(j.latitude), lon: str(j.longitude) } })
  const verified = new Map<string, Record<string, string>>()
  for (const svc of asArr(j.data) as Array<Record<string, unknown>>) {
    const port = str(svc.port)
    const proto = str(svc.transport) || "tcp"
    const product = str(svc.product)
    const version = str(svc.version)
    if (product) {
      const v = `${product}${version ? " " + version : ""}`
      add({ type: "technology", value: v, link: `serves ${port}/${proto}`, props: { port, transport: proto, cpe: asArr(svc.cpe).map(str).join(" "), module: str((svc._shodan as Record<string, unknown> | undefined)?.module) } })
    }
    const sv = svc.vulns as Record<string, Record<string, unknown>> | undefined
    if (sv && typeof sv === "object") for (const [cve, info] of Object.entries(sv)) verified.set(cve.toUpperCase(), { cvss: str(info?.cvss), verified: info?.verified ? "yes" : "no", port })
  }
  const cves = new Set<string>([...asArr(j.vulns).map((v) => str(v).toUpperCase()), ...verified.keys()])
  for (const c of cves) if (/^CVE-\d{4}-\d+$/.test(c)) add({ type: "vulnerability", value: c, link: "vulnerable to (Shodan)", props: { source: "Shodan", ...(verified.get(c) || { verified: "no" }) } })
  const ports = asArr(j.ports).map(str).filter(Boolean)
  return {
    ok: true,
    entities: ents,
    inputProps: {
      ...(ports.length ? { open_ports: ports.join(",") } : {}),
      ...(str(j.os) ? { os: str(j.os) } : {}),
      ...(str(j.asn) ? { asn: str(j.asn) } : {}),
      ...(str(j.last_update) ? { shodan_last_update: str(j.last_update) } : {}),
    },
    messages: ents.length || ports.length ? [] : [`Shodan has no host data for ${ip}`],
  }
}

export function parseShodanDns(domain: string, body: unknown, limit: number): Extract<TransformOutput, { ok: true }> {
  const j = (body || {}) as Record<string, unknown>
  const bySub = new Map<string, TransformEntity>()
  for (const s of asArr(j.subdomains).map(str)) {
    const fq = s ? `${s}.${domain}` : domain
    if (s && isHost(fq) && !bySub.has(fq)) bySub.set(fq, { type: "domain", value: fq, link: "subdomain (Shodan DNS)", related: [] })
  }
  for (const r of asArr(j.data) as Array<Record<string, unknown>>) {
    const sub = str(r.subdomain)
    const fq = sub ? `${sub}.${domain}` : domain
    const type = str(r.type)
    const val = str(r.value).replace(/\.$/, "")
    if (!val) continue
    if (fq === domain) continue
    if (!bySub.has(fq) && isHost(fq)) bySub.set(fq, { type: "domain", value: fq, link: "subdomain (Shodan DNS)", related: [] })
    const ent = bySub.get(fq)
    if (!ent) continue
    if ((type === "A" || type === "AAAA") && isIp(val)) ent.related!.push({ type: "ip", value: val, link: type, props: { last_seen: str(r.last_seen) } })
    else if (type === "CNAME" && isHost(val)) ent.related!.push({ type: "domain", value: val, link: "CNAME", props: { last_seen: str(r.last_seen) } })
  }
  const all = [...bySub.values()].sort((a, b) => a.value.localeCompare(b.value))
  return { ok: true, entities: all.slice(0, limit), messages: all.length > limit ? [`${all.length} subdomains; showing ${limit}`] : all.length ? [] : [`Shodan DNS has no subdomains for ${domain}`] }
}

function ipOf(input: { type: string; value: string }): string | null {
  const v = input.value.trim()
  return isIp(v) ? v : null
}

export const SHODAN_TRANSFORMS: TransformDef[] = [
  {
    id: "sd.IPToShodanInternetDB",
    name: "IP → Shodan InternetDB (free)",
    description: "Shodan's free keyless InternetDB: open ports, hostnames, CPEs and (unverified) CVEs for a public IP.",
    inputTypes: ["ip"],
    outputTypes: ["domain", "technology", "vulnerability"],
    kind: "passive-network",
    cost: "free",
    provider: "Shodan InternetDB",
    async run(input, ctx: TransformCtx) {
      const ip = ipOf(input)
      if (!ip) return { ok: false, error: "not_an_ip" }
      if (isNonPublicIp(ip)) return { ok: false, error: "non_public_ip", detail: "Private/loopback/reserved IPs are never sent to third parties." }
      const r = await httpJson(ctx, `https://internetdb.shodan.io/${encodeURIComponent(ip)}`)
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: [`InternetDB has no data for ${ip}`] }
      if (!r.ok) return upstreamFailure("Shodan InternetDB", r)
      return parseInternetDb(ip, r.json)
    },
  },
  {
    id: "sd.IPToShodanHost",
    name: "IP → Shodan host (services, org, CVEs)",
    description: "Shodan API /shodan/host: services with product/version, org/ASN, hostnames, geolocation and CVEs.",
    inputTypes: ["ip"],
    outputTypes: ["organization", "domain", "location", "technology", "vulnerability"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Shodan",
    requires: ["SHODAN_API_KEY"],
    async run(input, ctx) {
      const ip = ipOf(input)
      if (!ip) return { ok: false, error: "not_an_ip" }
      if (isNonPublicIp(ip)) return { ok: false, error: "non_public_ip", detail: "Private/loopback/reserved IPs are never sent to third parties." }
      const key = connectorEnv("SHODAN_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set SHODAN_API_KEY" }
      const r = await httpJson(ctx, `${API}/shodan/host/${encodeURIComponent(ip)}?key=${encodeURIComponent(key)}`)
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: [`Shodan has no host record for ${ip}`] }
      if (!r.ok) return upstreamFailure("Shodan", r)
      return parseShodanHost(ip, r.json, ctx.limit ?? 200)
    },
  },
  {
    id: "sd.DomainToShodanDNS",
    name: "Domain → Shodan DNS (subdomains + records)",
    description: "Shodan API /dns/domain: known subdomains with their A/AAAA/CNAME records (uses query credits).",
    inputTypes: ["domain"],
    outputTypes: ["domain", "ip"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Shodan",
    requires: ["SHODAN_API_KEY"],
    async run(input, ctx) {
      const d = input.value.trim().toLowerCase().replace(/\.$/, "")
      if (!isHost(d)) return { ok: false, error: "not_a_hostname" }
      const key = connectorEnv("SHODAN_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set SHODAN_API_KEY" }
      const r = await httpJson(ctx, `${API}/dns/domain/${encodeURIComponent(d)}?key=${encodeURIComponent(key)}`)
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: [`Shodan DNS has no data for ${d}`] }
      if (!r.ok) return upstreamFailure("Shodan", r)
      return parseShodanDns(d, r.json, ctx.limit ?? 200)
    },
  },
]

/** Free key check: /api-info returns plan + remaining credits. Key never echoed. */
export async function probeShodan(ctx: TransformCtx = {}): Promise<{ ok: boolean; detail: string }> {
  const key = connectorEnv("SHODAN_API_KEY")
  if (!key) return { ok: false, detail: "needs key: SHODAN_API_KEY" }
  const r = await httpJson(ctx, `${API}/api-info?key=${encodeURIComponent(key)}`)
  if (!r.ok) return { ok: false, detail: r.status === 401 ? "key rejected (401)" : r.error }
  const j = r.json as Record<string, unknown>
  return { ok: true, detail: `plan ${str(j.plan) || "?"} · query credits ${str(j.query_credits)} · scan credits ${str(j.scan_credits)}` }
}
