export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { getPrivacyStatus } from "@/lib/privacy/privacyPolicy"
import { requireHubAuth } from "@/lib/security/api-auth"

/**
 * Privacy Fortress status — telemetry OFF, encryption, egress mode, Tor TCP check.
 * Never returns secrets or key material (fingerprint only).
 */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "privacy/status:GET" })
  if (authDenied) return authDenied
  try {
    const status = await getPrivacyStatus()
    return NextResponse.json(status)
  } catch (err) {
    const message = err instanceof Error ? err.message : "privacy status failed"
    return NextResponse.json(
      { ok: false, error: message.slice(0, 200), hold: "HOLD_VYRNA_UNSYNC" },
      { status: 500 },
    )
  }
}
