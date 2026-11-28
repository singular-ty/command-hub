export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { getHandsFreeStatus, HOLD } from "@/lib/handsfree/status"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * GET /api/handsfree/status — Hands-free Phase 4 aggregate.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · no secrets · no prompt logging.
 */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "handsfree/status:GET" })
  if (authDenied) return authDenied
  try {
    const status = await getHandsFreeStatus()
    return NextResponse.json(status)
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        service: "handsfree",
        hold: HOLD,
        lattice_sync: false,
        error: e instanceof Error ? e.message.slice(0, 200) : "status failed",
      },
      { status: 500 },
    )
  }
}
