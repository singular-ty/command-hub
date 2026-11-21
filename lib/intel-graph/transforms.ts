/**
 * Singular/ty local transforms — shared by the native intel graph AND the Maltego TRX server.
 * Every transform is real: local parsing, live DNS, public certificate-transparency (crt.sh),
 * the committed Tumbleweed corpus, or the operator's DB-search documents. No canned output.
 * Network access is injectable (ctx) so tests never hit the internet.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { defaultResolver, isFakeIp } from "./doh"
import fs from "fs"
import path from "path"
import { parseCsv } from "./csv"
import { mapExternalType, normalizeValue, type IntelNodeType } from "./model"
import { tumbleweedDir } from "./importers"
import { listJsonDocs, getJsonDoc } from "@/lib/db-search/store"
import { jsonTextSearch } from "@/lib/db-search/jsonpath"
import { connectorEnv } from "./connectors/common"
import { SHODAN_TRANSFORMS } from "./connectors/shodan"
import { EXPLOITDB_TRANSFORMS } from "./connectors/exploitdb"
import { LEAK_TRANSFORMS } from "./connectors/leaks"
import { OUTLIER_TRANSFORMS } from "./connectors/outlier"

export type TransformKind = "local" | "passive-network" | "corpus" | "keyed-api"
/** free = no account; keyed = needs the operator's own API key (may spend their credits/quota); local = on-box data. */
export type TransformCost = "free" | "keyed" | "local"

export interface TransformEntity {
  type: IntelNodeType
  value: string
  label?: string
  props?: Record<string, string>
  /** Edge label from the input entity to this one. */
  link: string
  /** Props for the input→entity edge (relationship-specific facts, e.g. passive-DNS first/last seen). */
  linkProps?: Record<string, string>
  /** Further entities linked FROM this entity (e.g. exploit → CVE, subdomain → IP). Lets one result chain-cross-link. */
  related?: Array<{ type: IntelNodeType; value: string; label?: string; link: string; props?: Record<string, string> }>
}
export type TransformOutput =
  | { ok: true; entities: TransformEntity[]; messages: string[]; inputProps?: Record<string, string> }
  | { ok: false; error: string; detail?: string }

export interface TransformResolver {
  resolve4(h: string): Promise<string[]>
  resolve6(h: string): Promise<string[]>
  resolveMx(h: string): Promise<Array<{ exchange: string; priority: number }>>
  resolveNs(h: string): Promise<string[]>
  resolveTxt(h: string): Promise<string[][]>
  reverse(ip: string): Promise<string[]>
}
export interface TransformCtx {
  resolver?: TransformResolver
  fetchImpl?: typeof fetch
  timeoutMs?: number
  limit?: number
  /** Injected delay for polling APIs (IntelX); tests pass a no-op. */
  sleep?: (ms: number) => Promise<void>
}

export interface TransformDef {
  id: string
  name: string
  description: string
  inputTypes: IntelNodeType[]
  outputTypes: IntelNodeType[]
  kind: TransformKind
  /** Defaults: local/corpus ⇒ "local", passive-network ⇒ "free". */
  cost?: TransformCost
  /** Upstream provider name shown in the UI (Shodan, Exploit-DB, HIBP…). */
  provider?: string
  /** Env vars that must ALL be set; otherwise the transform returns needs_key without calling out. */
  requires?: string[]
  run(input: { type: IntelNodeType; value: string }, ctx: TransformCtx): Promise<TransformOutput>
}

const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
/** DNS names may carry underscore labels (_spf, _dmarc, _domainkey). */
const DNSNAME_RE = /^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

function resolverOf(ctx: TransformCtx): TransformResolver {
  return ctx.resolver ?? defaultResolver(ctx.fetchImpl).resolver
}
function hostOf(type: IntelNodeType, value: string): string | null {
  let v = value.trim().toLowerCase()
  if (type === "email") v = v.split("@")[1] || ""
  if (type === "url") {
    try {
      v = new URL(value).hostname.toLowerCase()
    } catch {
      return null
    }
  }
  v = v.replace(/\.+$/, "")
  return HOST_RE.test(v) ? v : null
}
async function dnsSafe<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === "ENODATA" || code === "ENOTFOUND" || code === "ESERVFAIL" || code === "NXDOMAIN") return null
    throw e
  }
}

export const TRANSFORMS: TransformDef[] = [
  {
    id: "sd.EmailToDomain",
    name: "Email → Domain",
    description: "Splits an email address into its mail domain (local parse).",
    inputTypes: ["email"],
    outputTypes: ["domain"],
    kind: "local",
    async run(input) {
      const h = hostOf("email", input.value)
      if (!h) return { ok: false, error: "not_an_email" }
      return { ok: true, entities: [{ type: "domain", value: h, link: "at domain" }], messages: [] }
    },
  },
  {
    id: "sd.UrlToDomain",
    name: "URL → Domain",
    description: "Extracts the host of a URL (local parse).",
    inputTypes: ["url"],
    outputTypes: ["domain"],
    kind: "local",
    async run(input) {
      const h = hostOf("url", input.value)
      if (!h) return { ok: false, error: "not_a_url" }
      return { ok: true, entities: [{ type: "domain", value: h, link: "hosted on" }], messages: [] }
    },
  },
  {
    id: "sd.DomainToIP",
    name: "Domain → IP (DNS A/AAAA)",
    description: "Live DNS A and AAAA lookup (DNS-over-HTTPS by default; INTEL_GRAPH_DNS_MODE=system for the host resolver).",
    inputTypes: ["domain", "url", "email"],
    outputTypes: ["ip"],
    kind: "passive-network",
    async run(input, ctx) {
      const h = hostOf(input.type, input.value)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const r = resolverOf(ctx)
      const [a, aaaa] = await Promise.all([dnsSafe(r.resolve4(h)), dnsSafe(r.resolve6(h))])
      const ents: TransformEntity[] = [
        ...(a || []).map((ip) => ({ type: "ip" as const, value: ip, link: "A", props: { record: "A", host: h } })),
        ...(aaaa || []).map((ip) => ({ type: "ip" as const, value: ip, link: "AAAA", props: { record: "AAAA", host: h } })),
      ]
      const fake = ents.filter((e) => isFakeIp(e.value))
      if (fake.length) {
        return {
          ok: false,
          error: "resolver_fake_ip",
          detail: `Resolver returned ${fake.map((e) => e.value).join(", ")} (198.18.0.0/15 fake-IP proxy) — not a real answer. Use INTEL_GRAPH_DNS_MODE=doh.`,
        }
      }
      return { ok: true, entities: ents, messages: ents.length ? [] : [`No A/AAAA records for ${h}`] }
    },
  },
  {
    id: "sd.DomainToMX",
    name: "Domain → Mail servers (MX)",
    description: "Live DNS MX lookup.",
    inputTypes: ["domain", "email"],
    outputTypes: ["domain"],
    kind: "passive-network",
    async run(input, ctx) {
      const h = hostOf(input.type, input.value)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const mx = (await dnsSafe(resolverOf(ctx).resolveMx(h))) || []
      return {
        ok: true,
        entities: mx.map((m) => ({ type: "domain" as const, value: m.exchange, link: "MX", props: { record: "MX", priority: String(m.priority) } })),
        messages: mx.length ? [] : [`No MX records for ${h}`],
      }
    },
  },
  {
    id: "sd.DomainToNS",
    name: "Domain → Name servers (NS)",
    description: "Live DNS NS lookup.",
    inputTypes: ["domain"],
    outputTypes: ["domain"],
    kind: "passive-network",
    async run(input, ctx) {
      const h = hostOf(input.type, input.value)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const ns = (await dnsSafe(resolverOf(ctx).resolveNs(h))) || []
      return { ok: true, entities: ns.map((n) => ({ type: "domain" as const, value: n, link: "NS", props: { record: "NS" } })), messages: ns.length ? [] : [`No NS records for ${h}`] }
    },
  },
  {
    id: "sd.DomainToSPFIncludes",
    name: "Domain → SPF includes / IPs",
    description: "Live DNS TXT lookup; parses the SPF record's include:, ip4: and ip6: mechanisms (reveals mail providers).",
    inputTypes: ["domain"],
    outputTypes: ["domain", "ip"],
    kind: "passive-network",
    async run(input, ctx) {
      const h = hostOf(input.type, input.value)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const txt = (await dnsSafe(resolverOf(ctx).resolveTxt(h))) || []
      const spf = txt.map((parts) => parts.join("")).find((t) => /^v=spf1\b/i.test(t))
      if (!spf) return { ok: true, entities: [], messages: [`No SPF record for ${h}`] }
      const ents: TransformEntity[] = []
      for (const tok of spf.split(/\s+/)) {
        const m = tok.match(/^[+~?-]?(include|ip4|ip6|redirect)[:=](.+)$/i)
        if (!m) continue
        const mech = m[1].toLowerCase()
        const val = m[2].replace(/\/\d+$/, "")
        if (mech === "include" || mech === "redirect") {
          if (DNSNAME_RE.test(val)) ents.push({ type: "domain", value: val.toLowerCase(), link: `spf ${mech}`, props: { spf: spf.slice(0, 500) } })
        } else ents.push({ type: "ip", value: val, link: `spf ${mech}`, props: { cidr: m[2] } })
      }
      return { ok: true, entities: ents, messages: [] }
    },
  },
  {
    id: "sd.IPToReverseDNS",
    name: "IP → Reverse DNS (PTR)",
    description: "Live PTR lookup.",
    inputTypes: ["ip"],
    outputTypes: ["domain"],
    kind: "passive-network",
    async run(input, ctx) {
      const ip = input.value.trim()
      if (!IPV4_RE.test(ip) && !/^[0-9a-f:]+$/i.test(ip)) return { ok: false, error: "not_an_ip" }
      const names = (await dnsSafe(resolverOf(ctx).reverse(ip))) || []
      return { ok: true, entities: names.map((n) => ({ type: "domain" as const, value: n, link: "PTR", props: { record: "PTR" } })), messages: names.length ? [] : [`No PTR for ${ip}`] }
    },
  },
  {
    id: "sd.DomainToSubdomainsCT",
    name: "Domain → Subdomains (certificate transparency)",
    description: "Queries the public crt.sh certificate-transparency index for names on certificates issued under the domain.",
    inputTypes: ["domain"],
    outputTypes: ["domain"],
    kind: "passive-network",
    async run(input, ctx) {
      const h = hostOf(input.type, input.value)
      if (!h) return { ok: false, error: "not_a_hostname" }
      const f = ctx.fetchImpl ?? fetch
      const limit = Math.min(Math.max(ctx.limit ?? 200, 1), 1000)
      let body: unknown
      try {
        const res = await f(`https://crt.sh/?q=${encodeURIComponent("%." + h)}&output=json`, {
          headers: { accept: "application/json", "user-agent": "singularity-command-hub/intel-graph" },
          signal: AbortSignal.timeout(ctx.timeoutMs ?? 25_000),
        })
        if (!res.ok) return { ok: false, error: "crtsh_http_error", detail: `crt.sh HTTP ${res.status}` }
        body = await res.json()
      } catch (e) {
        return { ok: false, error: "crtsh_unreachable", detail: (e as Error).message }
      }
      return { ok: true, ...parseCrtSh(body, h, limit) }
    },
  },
  {
    id: "sd.ToTumbleweedRelated",
    name: "Entity → Tumbleweed corpus relations",
    description: "Finds the entity by name/alias in the committed Tumbleweed corpus and returns its documented relations.",
    inputTypes: ["person", "organization", "location", "technology", "program", "patent", "event", "signal", "note"],
    outputTypes: ["person", "organization", "location", "technology", "program", "patent", "event", "signal"],
    kind: "corpus",
    async run(input, ctx) {
      return tumbleweedRelated(input.value, ctx.limit ?? 100)
    },
  },
  {
    id: "sd.ToDbSearchMatches",
    name: "Entity → DB-search JSON matches",
    description: "Text-searches every JSON document uploaded to the DB Search Suite for the entity value.",
    inputTypes: [...(["person", "organization", "username", "email", "phone", "domain", "url", "ip", "location", "note"] as IntelNodeType[])],
    outputTypes: ["record"],
    kind: "corpus",
    async run(input, ctx) {
      const docs = listJsonDocs()
      if (!docs.length) return { ok: true, entities: [], messages: ["No JSON documents in the DB Search Suite — upload one at /intelligence/db-search"] }
      const ents: TransformEntity[] = []
      const cap = ctx.limit ?? 100
      for (const d of docs) {
        const doc = getJsonDoc(d.id)
        if (!doc) continue
        const { matches } = jsonTextSearch(doc.data, input.value, cap)
        for (const m of matches) {
          if (ents.length >= cap) break
          ents.push({ type: "record", value: `${d.name}${m.path}`, link: "found in", props: { doc: d.name, doc_id: d.id, json_path: m.path, value: typeof m.value === "object" ? JSON.stringify(m.value).slice(0, 500) : String(m.value) } })
        }
      }
      return { ok: true, entities: ents, messages: ents.length ? [] : [`"${input.value}" not found in ${docs.length} document(s)`] }
    },
  },
]

TRANSFORMS.push(...SHODAN_TRANSFORMS, ...EXPLOITDB_TRANSFORMS, ...LEAK_TRANSFORMS, ...OUTLIER_TRANSFORMS)

/** Env vars a transform needs that are not set (literal reads live in each connector's keyFor()). */
export function missingKeys(t: TransformDef): string[] {
  return (t.requires || []).filter((k) => !connectorEnv(k))
}
export function costOf(t: TransformDef): TransformCost {
  return t.cost || (t.kind === "passive-network" ? "free" : t.kind === "keyed-api" ? "keyed" : "local")
}

export function getTransform(id: string): TransformDef | undefined {
  return TRANSFORMS.find((t) => t.id === id)
}
export function transformsFor(type: IntelNodeType): TransformDef[] {
  return TRANSFORMS.filter((t) => t.inputTypes.includes(type))
}
export function listTransformMeta() {
  return TRANSFORMS.map(({ run: _run, ...m }) => {
    const missing = missingKeys(m as TransformDef)
    return { ...m, cost: costOf(m as TransformDef), configured: missing.length === 0, missing }
  })
}

/** Parse crt.sh JSON (array of {name_value, issuer_name, not_before, ...}). Exported for tests. */
export function parseCrtSh(body: unknown, apex: string, limit: number): { entities: TransformEntity[]; messages: string[] } {
  if (!Array.isArray(body)) return { entities: [], messages: ["crt.sh returned no JSON array"] }
  const seen = new Map<string, { first: string; issuer: string }>()
  for (const row of body as Array<Record<string, unknown>>) {
    const names = String(row.name_value ?? "").split(/\n+/)
    for (let n of names) {
      n = n.trim().toLowerCase().replace(/^\*\./, "")
      if (!n || n === apex || !(n === apex || n.endsWith("." + apex)) || !HOST_RE.test(n)) continue
      const nb = String(row.not_before ?? "")
      const prev = seen.get(n)
      if (!prev || (nb && nb < prev.first)) seen.set(n, { first: nb, issuer: String(row.issuer_name ?? "").slice(0, 200) })
    }
  }
  const all = [...seen.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  const entities = all.slice(0, limit).map(([n, v]) => ({ type: "domain" as const, value: n, link: "CT subdomain", props: { first_seen_cert: v.first, issuer: v.issuer } }))
  const messages = all.length > limit ? [`${all.length} names found; showing ${limit}`] : all.length ? [] : [`No CT subdomains for ${apex}`]
  return { entities, messages }
}

function tumbleweedRelated(name: string, limit: number): TransformOutput {
  const dir = tumbleweedDir()
  const entF = path.join(dir, "tumbleweed-entities.csv")
  const relF = path.join(dir, "tumbleweed-relations.csv")
  if (!fs.existsSync(entF) || !fs.existsSync(relF)) return { ok: false, error: "tumbleweed_missing" }
  const q = normalizeValue("note", name)
  const ents = parseCsv(fs.readFileSync(entF, "utf8"))
  const hit = ents.find(
    (e) => normalizeValue("note", e.name) === q || e.aliases.split(/[;|]/).some((a) => a.trim() && normalizeValue("note", a) === q),
  )
  if (!hit) return { ok: true, entities: [], messages: [`"${name}" is not an entity in the Tumbleweed corpus`] }
  const byId = new Map(ents.map((e) => [e.entity_id, e]))
  const out: TransformEntity[] = []
  for (const r of parseCsv(fs.readFileSync(relF, "utf8"))) {
    if (out.length >= limit) break
    const other = r.from_id === hit.entity_id ? r.to_id : r.to_id === hit.entity_id ? r.from_id : null
    if (!other) continue
    const e = byId.get(other)
    const otherName = e?.name || (r.from_id === other ? r.from_name : r.to_name)
    if (!otherName) continue
    out.push({
      type: mapExternalType(e?.type || other.split(":")[0]),
      value: otherName,
      link: r.relationship || "related",
      props: { evidence_class: r.evidence_class, status: r.status, supporting_records: r.supporting_records, tumbleweed_id: other },
    })
  }
  return { ok: true, entities: out, messages: out.length ? [] : [`${hit.name} has no recorded relations`] }
}
