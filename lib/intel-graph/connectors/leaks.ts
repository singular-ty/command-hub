/**
 * Breach / leak connectors.
 *  - Free: HIBP domain breach catalog (no key), XposedOrNot email check (no key).
 *  - Keyed (operator's paid account): HIBP breachedaccount, DeHashed v2, Leak-Lookup, Intelligence X.
 * Passwords, hashes, salts and other secret fields are NEVER copied into the graph — only the fact that a
 * record carried them ("has_password: yes"). Without a key every keyed transform returns needs_key.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { IntelNodeType } from "../model"
import type { TransformCtx, TransformDef, TransformEntity, TransformOutput } from "../transforms"
import { SECRET_FIELD_RE, asArr, connectorEnv, httpJson, isHost, isIp, str, upstreamFailure } from "./common"

type Ok = Extract<TransformOutput, { ok: true }>
type Related = NonNullable<TransformEntity["related"]>

const HIBP = "https://haveibeenpwned.com/api/v3"
const stripHtml = (s: string) => s.replace(/<[^>]+>/g, "").slice(0, 500)

export function parseHibpBreaches(body: unknown, link: string): Ok {
  const ents: TransformEntity[] = []
  for (const b of asArr(body) as Array<Record<string, unknown>>) {
    const name = str(b.Name)
    if (!name) continue
    const domain = str(b.Domain).toLowerCase()
    ents.push({
      type: "breach",
      value: name,
      label: str(b.Title) || name,
      link,
      props: {
        breach_date: str(b.BreachDate),
        added: str(b.AddedDate),
        pwn_count: str(b.PwnCount),
        data_classes: asArr(b.DataClasses).map(str).join(", "),
        verified: b.IsVerified ? "yes" : "no",
        ...(b.IsSensitive ? { sensitive: "yes" } : {}),
        description: stripHtml(str(b.Description)),
        source: "Have I Been Pwned",
      },
      related: domain && isHost(domain) ? [{ type: "domain", value: domain, link: "breached site" }] : [],
    })
  }
  return { ok: true, entities: ents, messages: [] }
}

export function parseXposedOrNot(body: unknown, limit = 200): Ok {
  const j = (body || {}) as Record<string, unknown>
  const list = asArr(j.breaches)
  const all = (Array.isArray(list[0]) ? (list[0] as unknown[]) : list).map(str).filter(Boolean)
  const names = all.slice(0, limit)
  return {
    ok: true,
    entities: names.map((n) => ({ type: "breach" as const, value: n, link: "exposed in (XposedOrNot)", props: { source: "XposedOrNot" } })),
    messages: all.length > limit ? [`XposedOrNot: ${all.length} breaches; showing ${limit}`] : names.length ? [] : ["XposedOrNot: no breaches for this email"],
  }
}

/** Co-occurring selectors from a breach record (secret fields dropped). */
function selectorsFromRecord(rec: Record<string, unknown>, exclude: string, dbName: string): Related {
  const out: Related = []
  const push = (type: IntelNodeType, raw: unknown) => {
    for (const v0 of asArr(raw)) {
      const v = str(v0)
      if (!v || v.toLowerCase() === exclude.toLowerCase() || v.length > 200) continue
      if (type === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) continue
      if (type === "ip" && !isIp(v)) continue
      out.push({ type, value: v, link: `co-occurs in ${dbName}` })
    }
  }
  for (const [k, v] of Object.entries(rec)) {
    const key = k.toLowerCase()
    if (SECRET_FIELD_RE.test(key)) continue
    if (/^(email|email_?address2?|emailaddress2?|email2)$/.test(key)) push("email", v)
    else if (/^(username|uname|membername|login|social)$/.test(key)) push("username", v)
    else if (/^(name|fullname|full_name)$/.test(key)) push("person", v)
    else if (/^(phone|phone_?number|mobile)$/.test(key)) push("phone", v)
    else if (/^(ip_?address|ipaddress|lastip|regip)$/.test(key)) push("ip", v)
  }
  return out
}

function secretFlags(rec: Record<string, unknown>): string[] {
  return Object.entries(rec).filter(([k, v]) => SECRET_FIELD_RE.test(k) && asArr(v).some((x) => str(x))).map(([k]) => k.toLowerCase())
}

function dedupeRelated(r: Related, cap: number): Related {
  const seen = new Set<string>()
  const out: Related = []
  for (const x of r) {
    const k = `${x.type}:${x.value.toLowerCase()}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push(x)
    if (out.length >= cap) break
  }
  return out
}

export function parseDeHashed(body: unknown, query: string, limit: number): Ok {
  const j = (body || {}) as Record<string, unknown>
  const byDb = new Map<string, { count: number; fields: Set<string>; secrets: Set<string>; related: Related }>()
  for (const e of asArr(j.entries) as Array<Record<string, unknown>>) {
    const db = str(e.database_name) || "unknown database"
    const g = byDb.get(db) || { count: 0, fields: new Set<string>(), secrets: new Set<string>(), related: [] }
    g.count++
    for (const [k, v] of Object.entries(e)) if (k !== "id" && k !== "raw_record" && k !== "database_name" && asArr(v).some((x) => str(x))) (SECRET_FIELD_RE.test(k) ? g.secrets : g.fields).add(k)
    g.related.push(...selectorsFromRecord(e, query, db))
    byDb.set(db, g)
  }
  const ents: TransformEntity[] = [...byDb.entries()].slice(0, limit).map(([db, g]) => ({
    type: "breach",
    value: db,
    link: "exposed in (DeHashed)",
    props: {
      records: String(g.count),
      fields: [...g.fields].join(", "),
      ...(g.secrets.size ? { has_secrets: `yes (${[...g.secrets].join(", ")}) — values not imported` } : {}),
      source: "DeHashed",
    },
    related: dedupeRelated(g.related, 50),
  }))
  const msgs = [`DeHashed: ${str(j.total) || ents.length} total hit(s)${str(j.balance) ? `, balance ${str(j.balance)}` : ""}`]
  return { ok: true, entities: ents, messages: msgs }
}

export function parseLeakLookup(body: unknown, query: string, limit: number): TransformOutput {
  const j = (body || {}) as Record<string, unknown>
  if (str(j.error) === "true") {
    const m = str(j.message).toUpperCase()
    if (m.includes("INVALID API KEY") || m.includes("MISSING API KEY")) return { ok: false, error: "key_rejected", detail: `Leak-Lookup: ${str(j.message)}` }
    if (m.includes("LIMIT")) return { ok: false, error: "rate_limited", detail: `Leak-Lookup: ${str(j.message)}` }
    return { ok: false, error: "upstream_error", detail: `Leak-Lookup: ${str(j.message)}` }
  }
  const msg = (j.message || {}) as Record<string, unknown>
  const ents: TransformEntity[] = []
  let publicTier = true
  for (const [site, rows] of Object.entries(msg)) {
    if (ents.length >= limit) break
    const recs = asArr(rows) as Array<Record<string, unknown>>
    if (recs.length) publicTier = false
    const fields = new Set<string>()
    const secrets = new Set<string>()
    const related: Related = []
    for (const r of recs) {
      for (const [k, v] of Object.entries(r)) if (str(v)) (SECRET_FIELD_RE.test(k) ? secrets : fields).add(k)
      related.push(...selectorsFromRecord(r, query, site))
    }
    ents.push({
      type: "breach",
      value: site,
      link: "exposed in (Leak-Lookup)",
      props: {
        records: String(recs.length),
        ...(fields.size ? { fields: [...fields].join(", ") } : {}),
        ...(secrets.size ? { has_secrets: `yes (${[...secrets].join(", ")}) — values not imported` } : {}),
        source: "Leak-Lookup",
      },
      related: dedupeRelated(related, 50),
    })
  }
  return {
    ok: true,
    entities: ents,
    messages: [
      ...(ents.length ? [] : ["Leak-Lookup: no breaches for this selector"]),
      ...(ents.length && publicTier ? ["Leak-Lookup public key: breach names only (a private key returns record fields)."] : []),
    ],
  }
}

export function parseIntelXRecords(records: unknown[], limit: number): TransformEntity[] {
  const out: TransformEntity[] = []
  for (const r of records as Array<Record<string, unknown>>) {
    const id = str(r.systemid)
    if (!id || out.length >= limit) continue
    out.push({
      type: "document",
      value: `intelx:${id}`,
      label: (str(r.name) || id).slice(0, 200),
      link: "indexed in (IntelX)",
      props: {
        bucket: str(r.bucketh) || str(r.bucket),
        media: str(r.mediah) || str(r.media),
        date: str(r.date),
        added: str(r.added),
        size: str(r.size),
        intelx_url: `https://intelx.io/?did=${id}`,
        source: "Intelligence X",
      },
    })
  }
  return out
}

const DEHASHED_FIELD: Partial<Record<IntelNodeType, string>> = { email: "email", username: "username", phone: "phone", domain: "domain", ip: "ip_address", person: "name" }
const LEAKLOOKUP_TYPE: Partial<Record<IntelNodeType, string>> = { email: "email_address", username: "username", ip: "ipaddress", phone: "phone", domain: "domain", person: "fullname" }

const sleepDefault = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export const LEAK_TRANSFORMS: TransformDef[] = [
  {
    id: "sd.DomainToBreachCatalogHIBP",
    name: "Domain → breaches of that site (HIBP catalog, free)",
    description: "HIBP's public breach catalog filtered by domain — breaches OF the site, not of a mailbox. No key.",
    inputTypes: ["domain"],
    outputTypes: ["breach"],
    kind: "passive-network",
    cost: "free",
    provider: "Have I Been Pwned",
    async run(input, ctx) {
      const d = input.value.trim().toLowerCase()
      if (!isHost(d)) return { ok: false, error: "not_a_hostname" }
      const r = await httpJson(ctx, `${HIBP}/breaches?domain=${encodeURIComponent(d)}`)
      if (!r.ok) return upstreamFailure("HIBP", r)
      const out = parseHibpBreaches(r.json, "site breached in")
      return { ...out, messages: out.entities.length ? [] : [`HIBP catalog lists no breaches of ${d}`] }
    },
  },
  {
    id: "sd.EmailToBreachesXposedOrNot",
    name: "Email → breaches (XposedOrNot, free)",
    description: "XposedOrNot's free email exposure check (breach names).",
    inputTypes: ["email"],
    outputTypes: ["breach"],
    kind: "passive-network",
    cost: "free",
    provider: "XposedOrNot",
    async run(input, ctx) {
      const e = input.value.trim()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, error: "not_an_email" }
      const r = await httpJson(ctx, `https://api.xposedornot.com/v1/check-email/${encodeURIComponent(e)}`)
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: ["XposedOrNot: no breaches for this email"] }
      if (!r.ok) return upstreamFailure("XposedOrNot", r)
      return parseXposedOrNot(r.json, ctx.limit ?? 200)
    },
  },
  {
    id: "sd.EmailToBreachesHIBP",
    name: "Email → breaches (HIBP account, key)",
    description: "Have I Been Pwned /breachedaccount — authoritative per-mailbox breach list (paid HIBP_API_KEY).",
    inputTypes: ["email"],
    outputTypes: ["breach", "domain"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Have I Been Pwned",
    requires: ["HIBP_API_KEY"],
    async run(input, ctx) {
      const e = input.value.trim()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return { ok: false, error: "not_an_email" }
      const key = connectorEnv("HIBP_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set HIBP_API_KEY" }
      const r = await httpJson(ctx, `${HIBP}/breachedaccount/${encodeURIComponent(e)}?truncateResponse=false`, { headers: { "hibp-api-key": key } })
      if (!r.ok && r.status === 404) return { ok: true, entities: [], messages: ["HIBP: this account is not in any breach"] }
      if (!r.ok) return upstreamFailure("HIBP", r)
      return parseHibpBreaches(r.json, "exposed in (HIBP)")
    },
  },
  {
    id: "sd.DeHashedSearch",
    name: "Selector → DeHashed records (key)",
    description: "DeHashed v2 search: breach databases holding the selector + co-occurring emails/usernames/names/phones/IPs. Secrets are never imported.",
    inputTypes: ["email", "username", "phone", "domain", "ip", "person"],
    outputTypes: ["breach", "email", "username", "person", "phone", "ip"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "DeHashed",
    requires: ["DEHASHED_API_KEY"],
    async run(input, ctx) {
      const field = DEHASHED_FIELD[input.type]
      if (!field) return { ok: false, error: "input_type_not_supported" }
      const key = connectorEnv("DEHASHED_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set DEHASHED_API_KEY" }
      const v = input.value.trim().replace(/"/g, "")
      const size = Math.min(Math.max(ctx.limit ?? 100, 1), 10_000)
      const r = await httpJson(ctx, "https://api.dehashed.com/v2/search", {
        method: "POST",
        headers: { "content-type": "application/json", "Dehashed-Api-Key": key },
        body: JSON.stringify({ query: `${field}:"${v}"`, page: 1, size, de_dupe: true }),
      })
      if (!r.ok) return upstreamFailure("DeHashed", r)
      return parseDeHashed(r.json, v, ctx.limit ?? 200)
    },
  },
  {
    id: "sd.LeakLookupSearch",
    name: "Selector → Leak-Lookup breaches (key)",
    description: "Leak-Lookup search API: breach names (public key) or record fields (private key). Secrets are never imported.",
    inputTypes: ["email", "username", "phone", "domain", "ip", "person"],
    outputTypes: ["breach", "email", "username", "person", "phone", "ip"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Leak-Lookup",
    requires: ["LEAKLOOKUP_API_KEY"],
    async run(input, ctx) {
      const type = LEAKLOOKUP_TYPE[input.type]
      if (!type) return { ok: false, error: "input_type_not_supported" }
      const key = connectorEnv("LEAKLOOKUP_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set LEAKLOOKUP_API_KEY" }
      const v = input.value.trim()
      const r = await httpJson(ctx, "https://leak-lookup.com/api/search", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ key, type, query: v }).toString(),
      })
      if (!r.ok) return upstreamFailure("Leak-Lookup", r)
      return parseLeakLookup(r.json, v, ctx.limit ?? 200)
    },
  },
  {
    id: "sd.IntelXSearch",
    name: "Selector → Intelligence X documents (key)",
    description: "Intelligence X intelligent search (leaks, pastes, darknet, whois buckets your license allows). Returns document references, not contents.",
    inputTypes: ["email", "domain", "url", "ip", "username", "phone", "person"],
    outputTypes: ["document"],
    kind: "keyed-api",
    cost: "keyed",
    provider: "Intelligence X",
    requires: ["INTELX_API_KEY"],
    async run(input, ctx) {
      const key = connectorEnv("INTELX_API_KEY")
      if (!key) return { ok: false, error: "needs_key", detail: "Set INTELX_API_KEY" }
      const base = (connectorEnv("INTELX_API_URL") || "https://free.intelx.io").replace(/\/+$/, "")
      const limit = Math.min(Math.max(ctx.limit ?? 50, 1), 1000)
      const h = { "x-key": key, "content-type": "application/json" }
      const start = await httpJson(ctx, `${base}/intelligent/search`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ term: input.value.trim(), buckets: [], lookuplevel: 0, maxresults: limit, timeout: 5, datefrom: "", dateto: "", sort: 2, media: 0, terminate: [] }),
      })
      if (!start.ok) return upstreamFailure("Intelligence X", start)
      const sj = (start.json || {}) as Record<string, unknown>
      if (Number(sj.status) === 1) return { ok: false, error: "invalid_term", detail: "Intelligence X rejected the search term" }
      if (Number(sj.status) === 2) return { ok: false, error: "rate_limited", detail: "Intelligence X: max concurrent searches" }
      const id = str(sj.id)
      if (!id) return { ok: false, error: "upstream_error", detail: "Intelligence X returned no search id" }
      const sleep = ctx.sleep ?? sleepDefault
      const records: unknown[] = []
      for (let i = 0; i < 10 && records.length < limit; i++) {
        const r = await httpJson(ctx, `${base}/intelligent/search/result?id=${encodeURIComponent(id)}&limit=${limit}`, { headers: h })
        if (!r.ok) return upstreamFailure("Intelligence X", r)
        const rj = (r.json || {}) as Record<string, unknown>
        records.push(...asArr(rj.records))
        const st = Number(rj.status)
        if (st === 1 || st === 2) break // finished / not found
        await sleep(st === 3 ? 1000 : 250)
      }
      await httpJson(ctx, `${base}/intelligent/search/terminate?id=${encodeURIComponent(id)}`, { headers: h }).catch(() => null)
      const ents = parseIntelXRecords(records, limit)
      return { ok: true, entities: ents, messages: ents.length ? [`Intelligence X @ ${base}`] : ["Intelligence X: no results"] }
    },
  },
]

/** Free key checks where the provider offers one (never spends credits). */
export async function probeLeakConnector(id: "hibp" | "intelx", ctx: TransformCtx = {}): Promise<{ ok: boolean; detail: string }> {
  if (id === "hibp") {
    const key = connectorEnv("HIBP_API_KEY")
    if (!key) return { ok: false, detail: "needs key: HIBP_API_KEY" }
    const r = await httpJson(ctx, `${HIBP}/subscription/status`, { headers: { "hibp-api-key": key } })
    if (!r.ok) return { ok: false, detail: r.status === 401 ? "key rejected (401)" : r.error }
    const j = r.json as Record<string, unknown>
    return { ok: true, detail: `${str(j.SubscriptionName) || "subscription"} · ${str(j.Rpm)} rpm · expires ${str(j.SubscribedUntil).slice(0, 10)}` }
  }
  const key = connectorEnv("INTELX_API_KEY")
  if (!key) return { ok: false, detail: "needs key: INTELX_API_KEY" }
  const base = (connectorEnv("INTELX_API_URL") || "https://free.intelx.io").replace(/\/+$/, "")
  const r = await httpJson(ctx, `${base}/authenticate/info`, { headers: { "x-key": key } })
  if (!r.ok) return { ok: false, detail: r.status === 401 ? `key rejected by ${base} (401) — paid accounts use https://2.intelx.io` : r.error }
  const j = r.json as Record<string, unknown>
  const buckets = asArr(j.buckets).length
  return { ok: true, detail: `${base} · ${buckets} bucket(s) licensed` }
}
