export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { vaultHealth, vaultBaseUrl } from "@/lib/vault/client"
import { requireHubAuth } from "@/lib/security/api-auth"

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "vault/health:GET" })
  if (authDenied) return authDenied
  const result = await vaultHealth()
  const status = result.ok ? 200 : 503
  return NextResponse.json(
    { ...result, service: vaultBaseUrl() },
    { status },
  )
}
