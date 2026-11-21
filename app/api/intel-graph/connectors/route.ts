/**
 * /api/intel-graph/connectors — connector-mesh status (GET) and free key probes (POST {probe:id}).
 * Reports presence only; key material is never returned. Hub token required.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listConnectors, probeConnector } from "@/lib/intel-graph/connectors"

const SURFACE = "intel-graph:connectors"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const connectors = listConnectors()
  const summary = { ready: 0, "needs-key": 0, "not-installed": 0, "web-fallback": 0 } as Record<string, number>
  for (const c of connectors) summary[c.state] = (summary[c.state] || 0) + 1
  return NextResponse.json({ ok: true, connectors, summary })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const id = String(b.probe || "")
  if (!listConnectors().some((c) => c.id === id)) return NextResponse.json({ ok: false, error: "unknown_connector" }, { status: 404 })
  const r = await probeConnector(id)
  return NextResponse.json({ ok: true, connector: id, probe: r })
}
