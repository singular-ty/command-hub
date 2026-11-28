export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { verifySensorRequest } from "@/lib/heimdall/sensor/verify"
import { takeOrders } from "@/lib/heimdall/response/lane"

/**
 * GET /api/security/sensor/actions — the sensor's contain executor pulls its pending Tier A
 * orders (and reversal orders). Hub token AND per-sensor signature (empty body) required.
 */
export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "sensor:actions", requireInSecureMode: true })
  if (denied) return denied
  const v = verifySensorRequest(req, "")
  if (!v.ok) return NextResponse.json({ ok: false, error: v.error }, { status: v.status })
  return NextResponse.json({ ok: true, orders: takeOrders(v.sensor.sensor_id) })
}
