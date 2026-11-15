export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { HOLD, ghostRelayRoute, ghostRelaySnapshot } from "@/lib/ghostrelay"
import type { ModelCapability, PrivacyPolicy } from "@/lib/compute-fabric/types"

/**
 * GhostRelay — provider adapter inventory and local-first routing.
 * GET  — adapter snapshot (local Ollama probed; remotes not_configured unless env is set)
 * POST — route (requireHubAuth as-is). Default privacy is local-only.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export async function GET() {
  return NextResponse.json(await ghostRelaySnapshot())
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "route"

  if (action === "route") {
    const denied = requireHubAuth(req, { surface: "ghostrelay:route", requireInSecureMode: true })
    if (denied) return denied
    const privacy: PrivacyPolicy = body.privacy === "remote-ok" ? "remote-ok" : "local-only"
    const capability = typeof body.capability === "string" ? (body.capability as ModelCapability) : "text"
    const modelPreference = typeof body.modelPreference === "string" ? body.modelPreference : undefined
    const { decision, adapters } = await ghostRelayRoute({
      privacy,
      capability,
      modelPreference,
      requestId: typeof body.requestId === "string" ? body.requestId : undefined,
    })
    return NextResponse.json({
      ok: decision.outcome === "routed_local" || decision.outcome === "routed_remote",
      route: decision,
      adapters,
      hold: HOLD,
      lattice_sync: false,
    })
  }

  if (action === "status") {
    return NextResponse.json(await ghostRelaySnapshot())
  }

  return NextResponse.json({ ok: false, error: `unknown action ${action}`, hold: HOLD, lattice_sync: false }, { status: 400 })
}
