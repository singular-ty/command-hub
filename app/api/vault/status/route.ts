export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { vaultHealth, vaultStats, vaultBaseUrl, vaultToken } from "@/lib/vault/client"
import { requireHubAuth } from "@/lib/security/api-auth"

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "vault/status:GET" })
  if (authDenied) return authDenied
  const health = await vaultHealth()
  const stats = health.ok ? await vaultStats() : null
  return NextResponse.json({
    ok: health.ok,
    degraded: !health.ok,
    reason: health.ok ? undefined : health.reason,
    service: vaultBaseUrl(),
    tokenConfigured: Boolean(vaultToken()),
    health,
    stats: stats && stats.ok ? stats : null,
  })
}
