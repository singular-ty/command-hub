export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { HOLD, listComputeEvents } from "@/lib/signalframe/compute-events"

/**
 * GET — recent normalized compute events (route/job/node/artifact).
 * Metadata only: ids, hashes, outcomes. No prompt bodies or secrets.
 */
export async function GET(req: Request) {
  const limit = Number(new URL(req.url).searchParams.get("limit") || "100")
  return NextResponse.json({
    ok: true,
    events: listComputeEvents(Number.isFinite(limit) ? limit : 100),
    hold: HOLD,
    lattice_sync: false,
  })
}
