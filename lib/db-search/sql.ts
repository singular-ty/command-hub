/**
 * Read-only SQL runners for Postgres (pg) and SQLite (node:sqlite).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "fs"
import path from "path"
import { DatabaseSync } from "node:sqlite"
import pg from "pg"
import {
  DEFAULT_MAX_ROWS,
  DEFAULT_STATEMENT_TIMEOUT_MS,
  type SqlDialect,
  type SqlQueryResult,
} from "./types"
import { assertReadOnlySearchSql } from "./sql-guard"
import { resolvePostgres, resolveSqlite } from "./connections"

function clampLimit(n: number | undefined): number {
  const max = Number(process.env.DB_SEARCH_MAX_ROWS || DEFAULT_MAX_ROWS)
  const v = typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : max
  return Math.min(Math.max(v, 1), max)
}

function cell(v: unknown): unknown {
  if (v === null || v === undefined) return v
  if (typeof v === "bigint") return v.toString()
  if (Buffer.isBuffer(v)) return `<bytes:${v.byteLength}>`
  if (v instanceof Date) return v.toISOString()
  if (typeof v === "object") {
    // pg returns JSON already parsed sometimes; leave as-is if plain
    try {
      JSON.stringify(v)
      return v
    } catch {
      return String(v)
    }
  }
  return v
}

export async function runPostgresQuery(input: {
  sql: string
  params?: unknown[]
  limit?: number
}): Promise<SqlQueryResult | { ok: false; error: string; detail?: string }> {
  const cfg = resolvePostgres()
  if (!cfg.configured) return { ok: false, error: "no_db_configured", detail: cfg.reason }
  let sql: string
  try {
    sql = assertReadOnlySearchSql(input.sql)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const limit = clampLimit(input.limit)
  const params = Array.isArray(input.params) ? input.params : []
  const timeout = Number(process.env.DB_SEARCH_STATEMENT_TIMEOUT_MS || DEFAULT_STATEMENT_TIMEOUT_MS)
  const client = new pg.Client({ connectionString: cfg.url, connectionTimeoutMillis: 5_000, query_timeout: timeout })
  const t0 = Date.now()
  try {
    await client.connect()
    await client.query(`SET statement_timeout = ${Math.max(1000, timeout)}`)
    const wrapped = `SELECT * FROM (${sql}) AS _db_search_q LIMIT ${limit + 1}`
    // Only wrap SELECT/WITH; EXPLAIN/SHOW/VALUES run as-is
    const first = sql.replace(/^\(+/, "").trim().split(/\s+/)[0]?.toUpperCase() || ""
    const result =
      first === "SELECT" || first === "WITH"
        ? await client.query(wrapped, params)
        : await client.query(sql, params)
    const columns = result.fields?.map((f) => f.name) || []
    const rawRows = result.rows || []
    // When we wrapped, rows are objects; normalize to arrays
    let rows: unknown[][]
    if (rawRows.length && !Array.isArray(rawRows[0]) && columns.length) {
      rows = rawRows.map((r) => columns.map((c) => cell((r as Record<string, unknown>)[c])))
    } else if (rawRows.length && Array.isArray(rawRows[0])) {
      rows = (rawRows as unknown[][]).map((r) => r.map(cell))
    } else if (!columns.length && rawRows.length) {
      const keys = Object.keys(rawRows[0] as object)
      rows = rawRows.map((r) => keys.map((c) => cell((r as Record<string, unknown>)[c])))
      return {
        ok: true,
        dialect: "postgres",
        columns: keys,
        rows: rows.slice(0, limit),
        rowCount: Math.min(rows.length, limit),
        truncated: rows.length > limit,
        durationMs: Date.now() - t0,
      }
    } else {
      rows = []
    }
    const truncated = rows.length > limit
    return {
      ok: true,
      dialect: "postgres",
      columns,
      rows: rows.slice(0, limit),
      rowCount: Math.min(rows.length, limit),
      truncated,
      durationMs: Date.now() - t0,
    }
  } catch (e) {
    return { ok: false, error: "query_failed", detail: (e as Error).message.slice(0, 400) }
  } finally {
    try {
      await client.end()
    } catch {
      /* ignore */
    }
  }
}

export function runSqliteQuery(input: {
  sql: string
  params?: unknown[]
  limit?: number
}): SqlQueryResult | { ok: false; error: string; detail?: string } {
  const cfg = resolveSqlite()
  if (!cfg.configured) return { ok: false, error: "no_db_configured", detail: cfg.reason }
  if (!cfg.exists) return { ok: false, error: "sqlite_missing", detail: `File not found: ${cfg.path}` }
  let sql: string
  try {
    sql = assertReadOnlySearchSql(input.sql)
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
  const limit = clampLimit(input.limit)
  const params = Array.isArray(input.params) ? input.params : []
  const t0 = Date.now()
  let db: DatabaseSync | null = null
  try {
    // Open read-only via URI
    const uri = `file:${cfg.path}?mode=ro`
    db = new DatabaseSync(uri, { open: true })
    const first = sql.replace(/^\(+/, "").trim().split(/\s+/)[0]?.toUpperCase() || ""
    const finalSql =
      first === "SELECT" || first === "WITH" ? `SELECT * FROM (${sql}) AS _db_search_q LIMIT ${limit + 1}` : sql
    const stmt = db.prepare(finalSql)
    const raw = (params.length ? stmt.all(...(params as Array<string | number | bigint | null | Uint8Array>)) : stmt.all()) as Record<string, unknown>[]
    const columns = raw.length ? Object.keys(raw[0]) : guessColumns(db, sql)
    const rows = raw.map((r) => columns.map((c) => cell(r[c])))
    const truncated = rows.length > limit
    return {
      ok: true,
      dialect: "sqlite",
      columns,
      rows: rows.slice(0, limit),
      rowCount: Math.min(rows.length, limit),
      truncated,
      durationMs: Date.now() - t0,
    }
  } catch (e) {
    return { ok: false, error: "query_failed", detail: (e as Error).message.slice(0, 400) }
  } finally {
    try {
      db?.close()
    } catch {
      /* ignore */
    }
  }
}

function guessColumns(db: DatabaseSync, sql: string): string[] {
  try {
    const stmt = db.prepare(`SELECT * FROM (${sql}) AS _q LIMIT 0`)
    stmt.all()
  } catch {
    /* ignore */
  }
  return []
}

export async function runSqlAuto(input: {
  dialect?: SqlDialect | "auto"
  sql: string
  params?: unknown[]
  limit?: number
}): Promise<SqlQueryResult | { ok: false; error: string; detail?: string }> {
  const d = input.dialect || "auto"
  if (d === "postgres") return runPostgresQuery(input)
  if (d === "sqlite") return runSqliteQuery(input)
  // auto: prefer postgres if configured, else sqlite
  const pgCfg = resolvePostgres()
  if (pgCfg.configured) return runPostgresQuery(input)
  const sq = resolveSqlite()
  if (sq.configured) return runSqliteQuery(input)
  return {
    ok: false,
    error: "no_db_configured",
    detail:
      "No database configured. Set DB_SEARCH_DATABASE_URL (Postgres/Supabase) or DB_SEARCH_SQLITE_PATH (SQLite).",
  }
}

/** Create a tiny in-memory-style fixture file for tests (caller provides path). */
export function writeSqliteFixture(absPath: string, ddlAndSeed: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true, mode: 0o700 })
  if (fs.existsSync(absPath)) fs.unlinkSync(absPath)
  const db = new DatabaseSync(absPath)
  db.exec(ddlAndSeed)
  db.close()
}

