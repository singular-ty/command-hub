export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { HOLD, listSeatMessages } from "@/lib/s3v3n-panel/seat-bus"

/**
 * GET /api/s3v3n-panel/messages?taskId=&limit= — inter-seat messages (metadata only:
 * seats, kind, sha256, length, summary). No prompt or answer bodies.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "s3v3n-panel:messages" })
  if (denied) return denied
  const url = new URL(req.url)
  const limit = Number(url.searchParams.get("limit") || "100")
  const taskId = url.searchParams.get("taskId") || undefined
  return NextResponse.json({
    ok: true,
    messages: listSeatMessages({ limit: Number.isFinite(limit) ? limit : 100, taskId }),
    hold: HOLD,
    lattice_sync: false,
  })
}
