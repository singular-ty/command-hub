/**
 * Maltego TRX transform endpoint: POST MaltegoTransformRequestMessage XML to
 * /api/intel-graph/trx/<transformId>. Auth: Authorization: Bearer <hub token>, OR the
 * transform setting field "hub.token" inside the request (Maltego transform settings).
 * Maltego Desktop needs its own Maltego license; the native graph at /intelligence/graph does not.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { extractHubToken, requireHubAuth } from "@/lib/security/api-auth"
import { buildTrxException, buildTrxResponse, MALTEGO_TO_INTEL, parseTrxRequest } from "@/lib/intel-graph/maltego"
import { classifySelector } from "@/lib/intel-graph/model"
import { getTransform } from "@/lib/intel-graph/transforms"
import { runTransform } from "@/lib/intel-graph/service"

const SURFACE = "intel-graph:trx"

function xml(body: string, status = 200) {
  return new NextResponse(body, { status, headers: { "content-type": "text/xml; charset=utf-8" } })
}

export async function GET(_req: Request, { params }: { params: Promise<{ transform: string }> }) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(_req, { surface: "intel-graph/trx/[transform]:GET" })
  if (authDenied) return authDenied
  const { transform } = await params
  const t = getTransform(transform)
  if (!t) return NextResponse.json({ ok: false, error: "unknown_transform" }, { status: 404 })
  return NextResponse.json({ ok: true, id: t.id, name: t.name, inputTypes: t.inputTypes, method: "POST MaltegoTransformRequestMessage XML" })
}

export async function POST(req: Request, { params }: { params: Promise<{ transform: string }> }) {
  const { transform } = await params
  const raw = await req.text()
  let parsed
  try {
    parsed = parseTrxRequest(raw)
  } catch (e) {
    // Auth first even on malformed input, so unauthenticated callers learn nothing.
    const denied = requireHubAuth(req, { surface: SURFACE, requireInSecureMode: true })
    if (denied) return xml(buildTrxException("unauthorized: set the hub.token transform setting or Authorization header"), denied.status)
    return xml(buildTrxException(`bad request: ${(e as Error).message}`), 400)
  }
  const authReq = extractHubToken(req)
    ? req
    : new Request(req.url, { headers: parsed.transformFields["hub.token"] ? { authorization: `Bearer ${parsed.transformFields["hub.token"]}` } : {} })
  const denied = requireHubAuth(authReq, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return xml(buildTrxException("unauthorized: set the hub.token transform setting or Authorization header"), denied.status)

  const t = getTransform(transform)
  if (!t) return xml(buildTrxException(`unknown transform ${transform}`), 404)
  const mapped = MALTEGO_TO_INTEL[parsed.entityType]
  const type = !mapped || mapped === "note" ? classifySelector(parsed.value) : mapped
  if (!parsed.value) return xml(buildTrxException("entity value is empty"), 400)
  const r = await runTransform(t.id, { type, value: parsed.value }, { limit: parsed.softLimit ?? undefined }, "maltego")
  if (!r.ok) return xml(buildTrxException(`${r.error}${r.detail ? ": " + r.detail : ""}`), 200)
  return xml(buildTrxResponse(r.entities, r.messages))
}
