export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { rtlSweep, downsample } from "@/lib/live/rtlsdr"

/**
 * GET /api/sigint/spectrum?start=88M&end=108M&bin=50k[&buckets=50]
 * One real rtl_power sweep from an attached RTL-SDR, or receiver:"none" with what
 * is needed. Frequencies are validated/clamped in lib/live/rtlsdr.ts; argv only.
 */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "sigint:spectrum" })
  if (denied) return denied
  const q = req.nextUrl.searchParams
  const sweep = await rtlSweep({ start: q.get("start"), end: q.get("end"), bin: q.get("bin") })
  const buckets = Math.max(10, Math.min(200, Number(q.get("buckets")) || 50))
  return NextResponse.json({ ...sweep, bins: undefined, binCount: sweep.bins.length, display: downsample(sweep.bins, buckets) })
}
