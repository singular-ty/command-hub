/**
 * /api/db-search/json — upload / list / delete / query JSON documents.
 * Every method requires the hub token (fail closed).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { deleteJsonDoc, getJsonDoc, listJsonDocs, putJsonDoc } from "@/lib/db-search/store"
import { jsonPathQuery, jsonTextSearch } from "@/lib/db-search/jsonpath"
import { DEFAULT_MAX_JSON_MATCHES } from "@/lib/db-search/types"
import { publishQuerySummary } from "@/lib/db-search/publish"

const SURFACE = "db-search:json"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({ ok: true, docs: listJsonDocs() })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied

  const contentType = request.headers.get("content-type") || ""
  // Multipart upload
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData()
    const file = form.get("file")
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "file_required" }, { status: 400 })
    }
    const buf = Buffer.from(await file.arrayBuffer())
    const r = putJsonDoc({ name: file.name || "upload.json", raw: buf })
    if (!r.ok) return NextResponse.json(r, { status: 400 })
    return NextResponse.json(r)
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || "query")

  if (action === "list") {
    return NextResponse.json({ ok: true, docs: listJsonDocs() })
  }

  if (action === "upload") {
    const name = String(body.name || "document.json")
    if (body.json === undefined || body.json === null) {
      return NextResponse.json({ ok: false, error: "json_required" }, { status: 400 })
    }
    const raw = typeof body.json === "string" ? body.json : JSON.stringify(body.json)
    const r = putJsonDoc({ name, raw })
    if (!r.ok) return NextResponse.json(r, { status: 400 })
    return NextResponse.json(r)
  }

  if (action === "delete") {
    const id = String(body.id || body.docId || "")
    if (!id) return NextResponse.json({ ok: false, error: "id_required" }, { status: 400 })
    const ok = deleteJsonDoc(id)
    return NextResponse.json(ok ? { ok: true, deleted: id } : { ok: false, error: "not_found" }, { status: ok ? 200 : 404 })
  }

  if (action === "query") {
    const docId = String(body.docId || body.id || "")
    if (!docId) return NextResponse.json({ ok: false, error: "docId_required" }, { status: 400 })
    const doc = getJsonDoc(docId)
    if (!doc) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 })

    const mode = String(body.mode || "path") // path | text
    const expression = String(body.expression || body.query || "")
    const limit = Number(body.limit || process.env.DB_SEARCH_MAX_JSON_MATCHES || DEFAULT_MAX_JSON_MATCHES)

    try {
      const result =
        mode === "text"
          ? jsonTextSearch(doc.data, expression, limit)
          : jsonPathQuery(doc.data, expression || "$", limit)
      if (body.publish === true) {
        publishQuerySummary({
          kind: "json",
          from: body.from ? String(body.from) : undefined,
          summary: `doc=${doc.meta.name} expr=${expression.slice(0, 80)} matches=${result.matches.length}${result.truncated ? " (truncated)" : ""}`,
        })
      }
      return NextResponse.json({
        ok: true,
        docId,
        name: doc.meta.name,
        expression: expression || "$",
        mode,
        matchCount: result.matches.length,
        truncated: result.truncated,
        matches: result.matches,
      })
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 400 })
    }
  }

  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 })
}
