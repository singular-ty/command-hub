/**
 * N4 (Heimdall deep map 2026-11-27): /api/evidence/postgres no longer runs caller SQL.
 * Callers pick a query id from this allow-list and pass typed parameters. Values are bound
 * as $n parameters; identifiers (schema/table/column) are only accepted after they are
 * found in information_schema, then quoted. Every query runs inside
 * BEGIN READ ONLY with a statement_timeout, and is rolled back.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface PgLikeClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; fields?: { name: string }[] }>
}

export const EVIDENCE_QUERY_IDS = ["list_tables", "describe_table", "count_rows", "sample_rows", "find_rows"] as const
export type EvidenceQueryId = (typeof EVIDENCE_QUERY_IDS)[number]

export type EvidenceQueryResult =
  | { ok: true; query: EvidenceQueryId; columns: string[]; rows: unknown[][]; row_count: number }
  | { ok: false; error: string; status: number }

const SYSTEM_SCHEMAS = ["pg_catalog", "information_schema", "pg_toast"]
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_$]{0,62}$/

export function quoteIdent(id: string): string {
  if (!IDENT_RE.test(id)) throw new Error("bad_identifier")
  return `"${id.replace(/"/g, '""')}"`
}

function str(v: unknown, max = 200): string | null {
  return typeof v === "string" && v.length > 0 && v.length <= max ? v : null
}

async function tableExists(c: PgLikeClient, schema: string, table: string): Promise<boolean> {
  const r = await c.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2 AND NOT (table_schema = ANY($3::text[])) LIMIT 1`,
    [schema, table, SYSTEM_SCHEMAS],
  )
  return r.rows.length === 1
}

async function columnExists(c: PgLikeClient, schema: string, table: string, column: string): Promise<boolean> {
  const r = await c.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = $3 LIMIT 1`,
    [schema, table, column],
  )
  return r.rows.length === 1
}

function shape(query: EvidenceQueryId, res: { rows: Record<string, unknown>[]; fields?: { name: string }[] }, limit: number): EvidenceQueryResult {
  const columns = res.fields?.map((f) => f.name) ?? (res.rows[0] ? Object.keys(res.rows[0]) : [])
  const rows = res.rows.slice(0, limit).map((row) =>
    columns.map((col) => {
      const v = row[col]
      if (v === null || v === undefined) return v ?? null
      if (typeof v === "object") return JSON.stringify(v)
      return v
    }),
  )
  return { ok: true, query, columns, rows, row_count: rows.length }
}

/** Validate the request body: only {query, params?, limit?} are accepted; raw `sql` is refused. */
export function parseEvidenceRequest(body: unknown):
  | { ok: true; query: EvidenceQueryId; params: Record<string, unknown>; limit: number }
  | { ok: false; error: string; status: number } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "body_must_be_object", status: 400 }
  const b = body as Record<string, unknown>
  if ("sql" in b) return { ok: false, error: "raw_sql_not_accepted", status: 400 }
  for (const k of Object.keys(b)) if (!["query", "params", "limit"].includes(k)) return { ok: false, error: `unknown_field:${k}`, status: 400 }
  const q = b.query
  if (typeof q !== "string" || !(EVIDENCE_QUERY_IDS as readonly string[]).includes(q)) return { ok: false, error: "unknown_query", status: 400 }
  const params = b.params === undefined ? {} : b.params
  if (!params || typeof params !== "object" || Array.isArray(params)) return { ok: false, error: "params_must_be_object", status: 400 }
  const limit = Math.min(200, Math.max(1, Number(b.limit) || 50))
  return { ok: true, query: q as EvidenceQueryId, params: params as Record<string, unknown>, limit }
}

/** Run one allow-listed query inside a READ ONLY transaction. Always rolls back. */
export async function runEvidenceQuery(
  c: PgLikeClient,
  query: EvidenceQueryId,
  params: Record<string, unknown>,
  limit: number,
  opts: { statementTimeoutMs?: number } = {},
): Promise<EvidenceQueryResult> {
  const timeout = Math.max(100, Math.min(30000, Math.floor(opts.statementTimeoutMs ?? 8000)))
  await c.query("BEGIN READ ONLY")
  try {
    await c.query(`SET LOCAL statement_timeout = ${timeout}`)
    const schema = str(params.schema, 63) ?? "public"
    switch (query) {
      case "list_tables": {
        const r = await c.query(
          `SELECT table_schema, table_name, table_type FROM information_schema.tables
             WHERE NOT (table_schema = ANY($1::text[])) ORDER BY table_schema, table_name LIMIT $2`,
          [SYSTEM_SCHEMAS, limit],
        )
        return shape(query, r, limit)
      }
      case "describe_table":
      case "count_rows":
      case "sample_rows":
      case "find_rows": {
        const table = str(params.table, 63)
        if (!table || !IDENT_RE.test(table) || !IDENT_RE.test(schema)) return { ok: false, error: "bad_table", status: 400 }
        if (!(await tableExists(c, schema, table))) return { ok: false, error: "table_not_found", status: 404 }
        const fq = `${quoteIdent(schema)}.${quoteIdent(table)}`
        if (query === "describe_table") {
          const r = await c.query(
            `SELECT column_name, data_type, is_nullable FROM information_schema.columns
               WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`,
            [schema, table],
          )
          return shape(query, r, 200)
        }
        if (query === "count_rows") return shape(query, await c.query(`SELECT count(*)::bigint AS count FROM ${fq}`), 1)
        if (query === "sample_rows") return shape(query, await c.query(`SELECT * FROM ${fq} LIMIT $1`, [limit]), limit)
        // find_rows: column::text ILIKE $1 (value escaped for LIKE metacharacters)
        const column = str(params.column, 63)
        const value = str(params.value, 500)
        if (!column || !IDENT_RE.test(column) || value === null) return { ok: false, error: "bad_column_or_value", status: 400 }
        if (!(await columnExists(c, schema, table, column))) return { ok: false, error: "column_not_found", status: 404 }
        const pattern = `%${value.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
        const r = await c.query(`SELECT * FROM ${fq} WHERE ${quoteIdent(column)}::text ILIKE $1 LIMIT $2`, [pattern, limit])
        return shape(query, r, limit)
      }
      default:
        return { ok: false, error: "unknown_query", status: 400 }
    }
  } finally {
    try {
      await c.query("ROLLBACK")
    } catch {
      /* connection already gone */
    }
  }
}
