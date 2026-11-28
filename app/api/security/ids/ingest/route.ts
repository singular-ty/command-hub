export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { recordIdsThreat, type IdsSeverity } from "@/lib/security/ids-status"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * Ingest a detection event from Edge middleware or local tooling.
 * N1/G1 (Heimdall 2026-11-27): hub token required (fail closed). Sensors use the signed
 * /api/security/sensor/ingest instead; this route may not claim a sensor source.
 */
export async function POST(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "ids:ingest", requireInSecureMode: true })
  if (denied) return denied
  try {
    const body = await req.json().catch(() => ({}))
    const severity = (["info", "low", "medium", "high", "critical"].includes(body?.severity)
      ? body.severity
      : "medium") as IdsSeverity
    const rawSource = typeof body?.source === "string" ? body.source.slice(0, 80) : "middleware"
    // Only the signed sensor route may write heimdall-sensor:* events.
    if (/^heimdall-sensor/i.test(rawSource)) {
      return NextResponse.json({ ok: false, error: "sensor_source_requires_signed_route" }, { status: 400 })
    }
    const source = rawSource
    const message = typeof body?.message === "string" ? body.message.slice(0, 400) : "unspecified"
    const blocked = Boolean(body?.blocked)
    recordIdsThreat({ severity, source, message, blocked })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "ingest failed" },
      { status: 500 },
    )
  }
}
