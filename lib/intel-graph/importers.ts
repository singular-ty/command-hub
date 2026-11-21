/**
 * Importers: turn REAL hub data into intel-graph nodes/edges.
 *  - Tumbleweed corpus (data/tumbleweed/*.csv, committed in the repo)
 *  - DB Search Suite JSON docs (JSONPath matches) and SQL result rows
 *  - OSINT: enrichment seeds (launcher pivots, no third-party query) and iKy task results
 * Nothing is synthesized: every node carries the source it came from.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"
import { parseCsv } from "./csv"
import { classifySelector, isNodeType, mapExternalType, nodeId, type IntelNodeType } from "./model"
import type { EdgeInput, NodeInput } from "./merge"
import { getJsonDoc } from "@/lib/db-search/store"
import { jsonPathQuery } from "@/lib/db-search/jsonpath"
import { runSqlAuto } from "@/lib/db-search/sql"
import type { SqlDialect } from "@/lib/db-search/types"

export interface ImportBatch {
  nodes: NodeInput[]
  edges: EdgeInput[]
  note?: string
}
export type ImportResult = ({ ok: true } & ImportBatch) | { ok: false; error: string; detail?: string; status?: number }

function resolveType(t: unknown, value: string): IntelNodeType {
  if (t === "auto" || t === undefined || t === null || t === "") return classifySelector(value)
  return isNodeType(t) ? t : classifySelector(value)
}

/* ───────────── Tumbleweed ───────────── */

export function tumbleweedDir(): string {
  return process.env.INTEL_GRAPH_TUMBLEWEED_DIR?.trim() || path.join(process.cwd(), "data", "tumbleweed")
}

export function importTumbleweed(opts: { minMentions?: number; limit?: number } = {}): ImportResult {
  const dir = tumbleweedDir()
  const ent = path.join(dir, "tumbleweed-entities.csv")
  const rel = path.join(dir, "tumbleweed-relations.csv")
  if (!fs.existsSync(ent)) return { ok: false, error: "tumbleweed_missing", detail: `${ent} not present`, status: 404 }
  const minMentions = Math.max(0, Number(opts.minMentions ?? 0))
  const limit = Math.min(Math.max(Number(opts.limit ?? 5000), 1), 20_000)
  const entities = parseCsv(fs.readFileSync(ent, "utf8"))
  const idMap = new Map<string, string>() // tumbleweed entity_id -> intel node id
  const nodes: NodeInput[] = []
  for (const e of entities) {
    if (nodes.length >= limit) break
    const mentions = Number(e.mention_count || 0)
    if (mentions < minMentions) continue
    const type = mapExternalType(e.type)
    const value = e.name || e.entity_id
    if (!value) continue
    nodes.push({
      type,
      value,
      label: e.name,
      source: "tumbleweed",
      props: {
        tumbleweed_id: e.entity_id,
        evidence_class: e.evidence_class,
        claim_status: e.claim_status,
        mention_count: e.mention_count,
        source_count: e.source_count,
        first_cited: e.first_cited,
        last_cited: e.last_cited,
        aliases: e.aliases,
        latitude: e.latitude,
        longitude: e.longitude,
        scope: e.scope,
      },
    })
    idMap.set(e.entity_id, nodeId(type, value))
  }
  const edges: EdgeInput[] = []
  if (fs.existsSync(rel)) {
    for (const r of parseCsv(fs.readFileSync(rel, "utf8"))) {
      const s = idMap.get(r.from_id)
      const t = idMap.get(r.to_id)
      if (!s || !t) continue
      edges.push({
        source: s,
        target: t,
        label: r.relationship || "related",
        origin: "tumbleweed",
        props: { evidence_class: r.evidence_class, status: r.status, supporting_records: r.supporting_records, method: r.method },
      })
    }
  }
  return { ok: true, nodes, edges, note: `${nodes.length} entities, ${edges.length} relations from data/tumbleweed` }
}

/* ───────────── DB Search: JSON ───────────── */

function flatProps(obj: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue
    if (typeof v === "object") continue
    out[k] = String(v)
  }
  return out
}

export function importDbSearchJson(opts: {
  docId: string
  expression: string
  type?: string
  valueKey?: string
  labelKey?: string
  limit?: number
}): ImportResult {
  const doc = getJsonDoc(String(opts.docId || ""))
  if (!doc) return { ok: false, error: "not_found", detail: "No DB-search JSON document with that id", status: 404 }
  let matches
  try {
    matches = jsonPathQuery(doc.data, opts.expression || "$", Math.min(Number(opts.limit ?? 2000), 5000)).matches
  } catch (e) {
    return { ok: false, error: (e as Error).message, status: 400 }
  }
  const nodes: NodeInput[] = []
  const docNode: NodeInput = { type: "document", value: `db-search:${doc.meta.id}`, label: doc.meta.name, source: "db-search-json", props: { sha256: doc.meta.sha256, bytes: String(doc.meta.bytes) } }
  nodes.push(docNode)
  const edges: EdgeInput[] = []
  const docId = nodeId("document", docNode.value)
  for (const m of matches) {
    let value: string | null = null
    let label: string | undefined
    let props: Record<string, string> = { json_path: m.path }
    if (m.value !== null && typeof m.value === "object" && !Array.isArray(m.value)) {
      const o = m.value as Record<string, unknown>
      const vk = opts.valueKey || ""
      if (vk && o[vk] !== undefined && o[vk] !== null) value = String(o[vk])
      if (opts.labelKey && o[opts.labelKey] != null) label = String(o[opts.labelKey])
      props = { ...props, ...flatProps(o) }
    } else if (m.value !== null && m.value !== undefined && typeof m.value !== "object") {
      value = String(m.value)
    }
    if (!value || !value.trim()) continue
    const type = resolveType(opts.type, value)
    nodes.push({ type, value, label, source: "db-search-json", props })
    edges.push({ source: docId, target: nodeId(type, value), label: "contains", origin: "db-search-json" })
  }
  if (nodes.length === 1) return { ok: false, error: "no_matches", detail: "Expression matched no importable values (use valueKey for object matches)", status: 422 }
  return { ok: true, nodes, edges, note: `${nodes.length - 1} values from ${doc.meta.name}` }
}

/* ───────────── DB Search: SQL ───────────── */

export async function importDbSearchSql(opts: {
  sql: string
  dialect?: SqlDialect | "auto"
  params?: unknown[]
  valueColumn: string
  type?: string
  linkColumn?: string
  linkType?: string
  edgeLabel?: string
  limit?: number
}): Promise<ImportResult> {
  if (!opts.valueColumn) return { ok: false, error: "valueColumn_required", status: 400 }
  const r = await runSqlAuto({ dialect: opts.dialect || "auto", sql: opts.sql, params: opts.params, limit: opts.limit })
  if (!r.ok) {
    const status = r.error === "no_db_configured" || r.error === "sqlite_missing" ? 503 : 400
    return { ok: false, error: r.error, detail: r.detail, status }
  }
  const vi = r.columns.indexOf(opts.valueColumn)
  if (vi < 0) return { ok: false, error: "column_not_found", detail: `${opts.valueColumn} not in [${r.columns.join(", ")}]`, status: 400 }
  const li = opts.linkColumn ? r.columns.indexOf(opts.linkColumn) : -1
  if (opts.linkColumn && li < 0) return { ok: false, error: "column_not_found", detail: `${opts.linkColumn} not in result`, status: 400 }
  const nodes: NodeInput[] = []
  const edges: EdgeInput[] = []
  for (const row of r.rows) {
    const raw = row[vi]
    if (raw === null || raw === undefined || String(raw).trim() === "") continue
    const value = String(raw)
    const type = resolveType(opts.type, value)
    const props: Record<string, string> = { sql_dialect: r.dialect }
    r.columns.forEach((c, i) => {
      if (i !== vi && row[i] !== null && row[i] !== undefined && typeof row[i] !== "object") props[c] = String(row[i])
    })
    nodes.push({ type, value, source: "db-search-sql", props })
    if (li >= 0) {
      const lraw = row[li]
      if (lraw !== null && lraw !== undefined && String(lraw).trim() !== "") {
        const lv = String(lraw)
        const lt = resolveType(opts.linkType, lv)
        nodes.push({ type: lt, value: lv, source: "db-search-sql", props: { sql_dialect: r.dialect } })
        edges.push({ source: nodeId(type, value), target: nodeId(lt, lv), label: opts.edgeLabel || opts.linkColumn || "related", origin: "db-search-sql" })
      }
    }
  }
  if (!nodes.length) return { ok: false, error: "no_rows", detail: "Query returned no importable values", status: 422 }
  return { ok: true, nodes, edges, note: `${r.rowCount} rows from ${r.dialect}${r.truncated ? " (truncated)" : ""}` }
}

/* ───────────── OSINT ───────────── */

/** Seed a selector. Pivot launch links (real public resources) are attached as props — no lookup is performed. */
export async function importOsintSeed(selector: string): Promise<ImportResult> {
  const s = String(selector || "").trim().slice(0, 200)
  if (!s) return { ok: false, error: "selector_required", status: 400 }
  const type = classifySelector(s)
  const { buildEnrichment } = await import("@/lib/offsec/osint/enrich")
  const enr = buildEnrichment(s)
  const props: Record<string, string> = { selector_class: type }
  if (!("error" in enr)) {
    for (const p of enr.pivots.slice(0, 12)) props[`pivot:${p.label}`] = p.url
  }
  return { ok: true, nodes: [{ type, value: type === "username" ? s.replace(/^@/, "") : s, source: "osint", props }], edges: [] }
}

/** Import a COMPLETED iKy task result (re-fetched server-side from the local iKy backend). */
export async function importIkyTask(task: string): Promise<ImportResult> {
  const { ikyTaskResult } = await import("@/lib/offsec/iky/client")
  const { normalizeIkyResult } = await import("@/lib/offsec/iky/normalize")
  const r = await ikyTaskResult(String(task || ""))
  if (!r.ok) return { ok: false, error: (r as { error?: string }).error || "iky_unavailable", status: (r as { status?: number }).status || 503 }
  const view = normalizeIkyResult(r.result)
  if (!view.param) return { ok: false, error: "iky_result_empty", status: 422 }
  const seedType = classifySelector(view.param)
  const seedId = nodeId(seedType, view.param)
  const mod = view.module || "iky"
  const nodes: NodeInput[] = [{ type: seedType, value: view.param, source: "osint", props: { iky_module: mod } }]
  const edges: EdgeInput[] = []
  const add = (type: IntelNodeType, value: string | null | undefined, label: string, props: Record<string, string> = {}) => {
    if (!value || !String(value).trim()) return
    nodes.push({ type, value: String(value), source: "osint", props: { iky_module: mod, ...props } })
    edges.push({ source: seedId, target: nodeId(type, String(value)), label, origin: "osint" })
  }
  for (const n of view.profile.names) add("person", n, "name")
  for (const e of view.profile.emails) add("email", e, "email")
  for (const u of view.profile.usernames) add("username", u, "username")
  for (const s of view.profile.social) {
    if (s.url) add("url", s.url, `account:${s.name}`)
    else if (s.username) add("username", s.username, `account:${s.name}`)
  }
  return { ok: true, nodes, edges, note: `iKy ${mod} result for ${view.param}` }
}
