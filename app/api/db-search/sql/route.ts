/**
 * /api/db-search/sql — read-only parameterized SQL against Postgres/SQLite.
 * Honest "no_db_configured" when nothing is set. Hub token required.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { runSqlAuto } from "@/lib/db-search/sql"
import { resolvePostgres, resolveSqlite, postgresPublicView, sqlitePublicView } from "@/lib/db-search/connections"
import { publishQuerySummary } from "@/lib/db-search/publish"
import type { SqlDialect } from "@/lib/db-search/types"

const SURFACE = "db-search:sql"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({
    ok: true,
    postgres: postgresPublicView(resolvePostgres()),
    sqlite: sqlitePublicView(resolveSqlite()),
  })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const sql = String(body.sql || "")
  if (!sql.trim()) {
    return NextResponse.json({ ok: false, error: "sql_required" }, { status: 400 })
  }
  const dialect = (body.dialect as SqlDialect | "auto" | undefined) || "auto"
  const params = Array.isArray(body.params) ? (body.params as unknown[]) : []
  const limit = typeof body.limit === "number" ? body.limit : undefined

  const result = await runSqlAuto({ dialect, sql, params, limit })
  if (!result.ok) {
    const status = result.error === "no_db_configured" || result.error === "sqlite_missing" ? 503 : 400
    return NextResponse.json(result, { status })
  }
  if (body.publish === true) {
    publishQuerySummary({
      kind: "sql",
      from: body.from ? String(body.from) : undefined,
      summary: `${result.dialect} rows=${result.rowCount}${result.truncated ? " (truncated)" : ""} ${result.durationMs}ms :: ${sql.slice(0, 100)}`,
    })
  }
  return NextResponse.json(result)
}
