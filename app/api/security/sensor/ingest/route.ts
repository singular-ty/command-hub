export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { requireSensorSignature } from "@/lib/heimdall/sensor/ingest"
import { registerResponseLane } from "@/lib/heimdall/response/lane"

registerResponseLane()

/**
 * POST /api/security/sensor/ingest — signed Heimdall sensor events (sensor architecture §5.3).
 * Requires BOTH the hub token (requireHubAuth) AND a valid per-sensor signature with replay
 * protection (timestamp window + nonce + per-boot seq). Events land in the signed, hash-chained
 * "sensor-events" audit stream and, in short form, in the legacy IDS ring; then the
 * sensor-response lane evaluates them (Tier A automatic containment / Tier B approval).
 */
export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "sensor:ingest", requireInSecureMode: true })
  if (denied) return denied
  const raw = await req.text()
  const r = await requireSensorSignature(req, raw)
  return NextResponse.json(r.body, { status: r.status })
}
