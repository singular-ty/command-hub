export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { buildIdsStatus, getAccountRails } from "@/lib/security/ids-status"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * GET /api/security/ids/status
 * Honest local IDS signals + Account Rails key-presence (booleans only).
 * Never returns secret values. HOLD_VYRNA_UNSYNC.
 */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "security/ids/status:GET" })
  if (authDenied) return authDenied
  try {
    const ids = buildIdsStatus()
    const accountRails = getAccountRails()
    return NextResponse.json({
      ...ids,
      accountRails,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "ids status failed"
    return NextResponse.json(
      { ok: false, error: message.replace(/sk-[a-zA-Z0-9_-]+/g, "[redacted]") },
      { status: 500 },
    )
  }
}
