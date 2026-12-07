export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Boot-gate session probe: returns only whether the caller holds a valid signed session cookie plus the hub's SECURE_MODE / open-lab flags. No data, no secrets.
import { type NextRequest } from "next/server"
import { json, sessionFrom } from "@/lib/aurora/http"
import { hasConfirmedOperator } from "@/lib/aurora/operators"
import { bootGateEnabled } from "@/lib/aurora/session"
import { isOpenLab, isSecureMode } from "@/lib/security/api-auth"

export async function GET(request: NextRequest) {
  const s = sessionFrom(request)
  return json({
    ok: true,
    authenticated: Boolean(s),
    username: s?.u ?? null,
    role: s?.r ?? null,
    expiresAt: s ? new Date(s.exp).toISOString() : null,
    bootGate: bootGateEnabled(),
    operatorsEnrolled: hasConfirmedOperator(),
    secureMode: isSecureMode(),
    openLab: isOpenLab(),
  })
}
