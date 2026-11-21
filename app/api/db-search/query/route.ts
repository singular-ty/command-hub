/**
 * POST /api/db-search/query — unified shared query API for terminals,
 * WhisperMesh, SignalFrame collab windows, and the UI.
 * Body: SharedQueryRequest ({ kind:'json'| 'sql', ... }). Hub token required.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getJsonDoc } from "@/lib/db-search/store"
import { jsonPathQuery, jsonTextSearch } from "@/lib/db-search/jsonpath"
import { runSqlAuto } from "@/lib/db-search/sql"
import { publishQuerySummary } from "@/lib/db-search/publish"
import { dbSearchCliHelp } from "@/lib/db-search/client"
import { DEFAULT_MAX_JSON_MATCHES, type SqlDialect } from "@/lib/db-search/types"

const SURFACE = "db-search:query"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({ ok: true, help: dbSearchCliHelp() })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const kind = String(body.kind || "")

  if (kind === "json") {
    const docId = String(body.docId || "")
    if (!docId) return NextResponse.json({ ok: false, error: "docId_required" }, { status: 400 })
    const doc = getJsonDoc(docId)
    if (!doc) return NextResponse.json({ ok: false, error: "not_found", detail: "No JSON document with that id. Upload one via /api/db-search/json or the UI." }, { status: 404 })
    const expression = String(body.expression || body.query || "$")
    const mode = String(body.mode || "path")
    const limit = Number(body.limit || process.env.DB_SEARCH_MAX_JSON_MATCHES || DEFAULT_MAX_JSON_MATCHES)
    try {
      const result =
        mode === "text"
          ? jsonTextSearch(doc.data, expression, limit)
          : jsonPathQuery(doc.data, expression, limit)
      if (body.publish === true) {
        publishQuerySummary({
          kind: "json",
          from: body.from ? String(body.from) : undefined,
          summary: `doc=${doc.meta.name} expr=${expression.slice(0, 80)} matches=${result.matches.length}`,
        })
      }
      return NextResponse.json({
        ok: true,
        kind: "json",
        docId,
        name: doc.meta.name,
        expression,
        mode,
        matchCount: result.matches.length,
        truncated: result.truncated,
        matches: result.matches,
      })
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 })
    }
  }

  if (kind === "sql") {
    const sql = String(body.sql || "")
    if (!sql.trim()) return NextResponse.json({ ok: false, error: "sql_required" }, { status: 400 })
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
        summary: `${result.dialect} rows=${result.rowCount} ${result.durationMs}ms :: ${sql.slice(0, 100)}`,
      })
    }
    return NextResponse.json({ ...result, kind: "sql" })
  }

  return NextResponse.json(
    { ok: false, error: "kind_required", detail: "Body must include kind: 'json' | 'sql'", help: dbSearchCliHelp() },
    { status: 400 },
  )
}
