/**
 * Companion Core — database awareness (read-only, bounded). Discovers the hub's ACTUAL stores — SQLite files under
 * data/ and local-data/, the DB Search Suite's configured SQLite/Postgres, the companion's own core/knowledge DBs and
 * the JSON document store — and offers schema introspection and read-only queries. SQLite is opened with readOnly,
 * every statement passes the hub's existing read-only SQL guard, and results are row-capped. No credentials are ever
 * returned; Postgres shows host only.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import { assertReadOnlySearchSql } from "@/lib/db-search/sql-guard"
import { resolvePostgres, resolveSqlite } from "@/lib/db-search/connections"
import { runPostgresQuery } from "@/lib/db-search/sql"
import { listJsonDocs } from "@/lib/db-search/store"
import { SECRET_PATH } from "@/lib/companion-ai/hub"
import { redactSecrets } from "@/lib/companion-ai/readonly-status"
import type { ToolDef, ToolResult } from "../types"
import { int, obj, str } from "./registry"

const SQLITE_EXT = /\.(db|sqlite|sqlite3)$/i
const MAX_ROWS = 200

export interface DbSource {
  id: string
  kind: "sqlite" | "postgres" | "json-docs"
  label: string
  path?: string
  host?: string
  sizeBytes?: number
}

function findSqlite(root: string, rel: string, depth: number, out: string[]) {
  if (depth < 0 || out.length > 200) return
  let ents: fs.Dirent[] = []
  try {
    ents = fs.readdirSync(path.join(root, rel), { withFileTypes: true })
  } catch {
    return
  }
  for (const e of ents) {
    const r = rel ? `${rel}/${e.name}` : e.name
    if (SECRET_PATH.test(r) || e.name === "node_modules" || e.name.startsWith(".")) continue
    if (e.isDirectory()) findSqlite(root, r, depth - 1, out)
    else if (SQLITE_EXT.test(e.name)) out.push(r)
  }
}

export function listSources(root = process.cwd()): DbSource[] {
  const out: DbSource[] = []
  const files: string[] = []
  for (const base of ["local-data", "data"]) findSqlite(root, base, 5, files)
  const coreDir = process.env.COMPANION_CORE_DATA_DIR?.trim()
  if (coreDir && fs.existsSync(coreDir)) for (const f of fs.readdirSync(coreDir)) if (SQLITE_EXT.test(f)) files.push(path.join(coreDir, f))
  const sq = resolveSqlite()
  if (sq.configured && sq.exists) files.push(sq.path)
  const seen = new Set<string>()
  for (const f of files) {
    const abs = path.isAbsolute(f) ? f : path.join(root, f)
    let real = abs
    try {
      real = fs.realpathSync(abs)
    } catch {
      continue
    }
    if (seen.has(real)) continue
    seen.add(real)
    const rel = real.startsWith(root + path.sep) ? path.relative(root, real) : real
    out.push({ id: `sqlite:${rel}`, kind: "sqlite", label: path.basename(real), path: rel, sizeBytes: fs.statSync(real).size })
  }
  const pg = resolvePostgres()
  if (pg.configured) out.push({ id: "postgres:default", kind: "postgres", label: `Postgres (${pg.source})`, host: pg.host })
  try {
    const docs = listJsonDocs()
    out.push({ id: "json-docs:db-search", kind: "json-docs", label: `DB Search JSON documents (${docs.length})` })
  } catch {
    /* store not initialised */
  }
  return out
}

function openSqlite(id: string, root = process.cwd()): DatabaseSync {
  const src = listSources(root).find((s) => s.id === id && s.kind === "sqlite")
  if (!src?.path) throw new Error(`unknown sqlite source ${id} (see database.list_sources)`)
  const abs = path.isAbsolute(src.path) ? src.path : path.join(root, src.path)
  return new DatabaseSync(abs, { readOnly: true })
}

function q(name: string) {
  return `"${name.replace(/"/g, '""')}"`
}

export function describeSqlite(id: string) {
  const db = openSqlite(id)
  try {
    const objs = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all() as Array<{ type: string; name: string; tbl_name: string; sql: string | null }>
    const tables = objs
      .filter((o) => o.type === "table")
      .map((t) => {
        const cols = db.prepare(`PRAGMA table_info(${q(t.name)})`).all() as Array<{ name: string; type: string; notnull: number; pk: number; dflt_value: unknown }>
        const fks = db.prepare(`PRAGMA foreign_key_list(${q(t.name)})`).all() as Array<{ table: string; from: string; to: string }>
        let rows: number | null = null
        try {
          rows = Number((db.prepare(`SELECT COUNT(*) AS n FROM ${q(t.name)}`).get() as { n: number }).n)
        } catch {
          /* virtual table without count */
        }
        return { name: t.name, rows, columns: cols.map((c) => ({ name: c.name, type: c.type, notNull: Boolean(c.notnull), pk: Boolean(c.pk) })), foreignKeys: fks.map((f) => ({ column: f.from, references: `${f.table}.${f.to}` })), virtual: /CREATE VIRTUAL/i.test(t.sql ?? "") }
      })
    const indexes = objs.filter((o) => o.type === "index").map((i) => ({ name: i.name, table: i.tbl_name }))
    const views = objs.filter((o) => o.type === "view").map((v) => v.name)
    return { source: id, dialect: "sqlite", tables, indexes, views }
  } finally {
    db.close()
  }
}

export function querySqlite(id: string, sql: string, limit = 50) {
  const clean = assertReadOnlySearchSql(sql)
  const lim = Math.min(Math.max(1, limit), MAX_ROWS)
  const db = openSqlite(id)
  try {
    const first = clean.replace(/^\(+/, "").trim().split(/\s+/)[0]?.toUpperCase() || ""
    const finalSql = first === "SELECT" || first === "WITH" ? `SELECT * FROM (${clean.replace(/;\s*$/, "")}) AS _cc_q LIMIT ${lim + 1}` : clean
    const t0 = Date.now()
    const raw = db.prepare(finalSql).all() as Record<string, unknown>[]
    const columns = raw.length ? Object.keys(raw[0]) : []
    const rows = raw.slice(0, lim).map((r) => columns.map((c) => (typeof r[c] === "bigint" ? String(r[c]) : r[c] instanceof Uint8Array ? `<bytes:${(r[c] as Uint8Array).byteLength}>` : r[c])))
    return { source: id, columns, rows: redactSecrets(rows), rowCount: rows.length, truncated: raw.length > lim, durationMs: Date.now() - t0 }
  } finally {
    db.close()
  }
}

const g = async (fn: () => unknown): Promise<ToolResult> => {
  try {
    return { ok: true, data: await fn() }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export const DATABASE_TOOLS: ToolDef[] = [
  { name: "database.list_sources", risk: "read", description: "Every database/store the hub actually has (SQLite files, configured Postgres host, JSON doc store) — discovered, not assumed", parameters: obj(), run: () => g(() => ({ sources: listSources() })) },
  {
    name: "database.describe_schema",
    risk: "read",
    description: "Tables, columns, primary/foreign keys, indexes, views and row counts of one source",
    parameters: obj({ source: str("source id from database.list_sources", 600) }, ["source"]),
    run: (a) =>
      g(async () => {
        const id = String(a.source)
        if (id.startsWith("sqlite:")) return describeSqlite(id)
        if (id === "postgres:default") {
          const r = await runPostgresQuery({ sql: "SELECT table_schema, table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog','information_schema') ORDER BY table_schema, table_name, ordinal_position", limit: 500 })
          if (!r.ok) throw new Error(`${r.error}${"detail" in r && r.detail ? `: ${r.detail}` : ""}`)
          return { source: id, ...r }
        }
        if (id === "json-docs:db-search") return { source: id, documents: listJsonDocs() }
        throw new Error(`unknown source ${id}`)
      }),
  },
  {
    name: "database.query_readonly",
    risk: "read",
    description: "Run ONE read-only SQL statement (SELECT/WITH/EXPLAIN/safe PRAGMA) against a source; row-capped at 200",
    parameters: obj({ source: str("source id", 600), sql: str("read-only SQL", 20_000), limit: int("max rows", 1, MAX_ROWS) }, ["source", "sql"]),
    run: (a) =>
      g(async () => {
        const id = String(a.source)
        if (id.startsWith("sqlite:")) return querySqlite(id, String(a.sql), Number(a.limit ?? 50))
        if (id === "postgres:default") {
          const r = await runPostgresQuery({ sql: String(a.sql), limit: Math.min(Number(a.limit ?? 50), MAX_ROWS) })
          if (!r.ok) throw new Error(`${r.error}${"detail" in r && r.detail ? `: ${r.detail}` : ""}`)
          return { source: id, ...r, rows: redactSecrets(r.rows) }
        }
        throw new Error(`query_readonly supports sqlite:* and postgres:default (got ${id})`)
      }),
  },
]
