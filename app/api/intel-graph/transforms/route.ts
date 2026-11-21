/**
 * /api/intel-graph/transforms — list transforms (GET) or run one standalone (POST {transform,type,value}).
 * Standalone runs do not modify the graph. Hub token required.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listTransformMeta } from "@/lib/intel-graph/transforms"
import { runTransform } from "@/lib/intel-graph/service"
import { isNodeType } from "@/lib/intel-graph/model"

const SURFACE = "intel-graph:transforms"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({ ok: true, transforms: listTransformMeta() })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  if (!isNodeType(b.type) || !b.value) return NextResponse.json({ ok: false, error: "type_and_value_required" }, { status: 400 })
  const r = await runTransform(String(b.transform || ""), { type: b.type, value: String(b.value) }, {}, b.operator ? String(b.operator) : undefined)
  return NextResponse.json(r, { status: r.ok ? 200 : r.error === "unknown_transform" ? 404 : r.error === "needs_key" ? 503 : 400 })
}
