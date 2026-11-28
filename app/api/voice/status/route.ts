export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { getVoiceStatus, HOLD } from "@/lib/voice/status"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * GET /api/voice/status — Hub Voice Bus Phase 3 aggregate.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · no secrets · no transcript logging.
 */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "voice/status:GET" })
  if (authDenied) return authDenied
  try {
    const status = await getVoiceStatus()
    return NextResponse.json(status)
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        service: "voice",
        error: e instanceof Error ? e.message.slice(0, 200) : "status failed",
        hold: HOLD,
        lattice_sync: false,
      },
      { status: 500 },
    )
  }
}
