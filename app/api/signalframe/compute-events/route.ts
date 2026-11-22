export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { HOLD, listComputeEvents } from "@/lib/signalframe/compute-events"
import { busStatus, guardSignalFrame, parseLimit, sfError } from "@/lib/signalframe/api-guard"

/**
 * GET — recent normalized compute events (route/job/node/artifact).
 * Metadata only: ids, hashes, outcomes. No prompt bodies or secrets.
 * Gated by lib/signalframe/api-guard (shared SignalFrame bus auth).
 */
const SURFACE = "signalframe.compute-events"

export async function GET(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: false, rate: "compute-events.get" })
  if (!g.ok) return g.response
  const url = new URL(req.url)
  const limit = parseLimit(url.searchParams.get("limit"), 100, 500)
  if (limit === null) return sfError(400, "invalid_schema", "limit must be an integer 1–500.", SURFACE)
  return NextResponse.json(
    {
      ok: true,
      bus: busStatus(),
      principal: { id: g.principal.id, kind: g.principal.kind },
      events: listComputeEvents(limit),
      hold: HOLD,
      lattice_sync: false,
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}
