export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { HOLD, ROUTE_CLASSES, ghostRelayHttpComplete, ghostRelayRoute, ghostRelaySnapshot } from "@/lib/ghostrelay"
import type { HttpAdapterKind, RouteClass } from "@/lib/ghostrelay"
import type { ModelCapability, PrivacyPolicy } from "@/lib/compute-fabric/types"

/**
 * GhostRelay — provider adapter inventory and local-first routing.
 * GET  — adapter snapshot (local Ollama probed; remotes not_configured unless env is set)
 * POST — route | complete | status (requireHubAuth as-is on mutating actions). Default privacy is local-only.
 * Route classes: private, fast, deep, vision, gpu-heavy. PRIVATE-tagged context never leaves local.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "ghostrelay:GET" })
  if (authDenied) return authDenied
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
    const routeClassRaw = typeof body.routeClass === "string" ? body.routeClass.trim().toLowerCase().replace(/[ _]/g, "-") : undefined
    const routeClass = ROUTE_CLASSES.includes(routeClassRaw as RouteClass) ? (routeClassRaw as RouteClass) : undefined
    const contextTags = Array.isArray(body.contextTags)
      ? body.contextTags.filter((t): t is string => typeof t === "string")
      : undefined
    const { decision, adapters } = await ghostRelayRoute({
      privacy,
      capability,
      modelPreference,
      requestId: typeof body.requestId === "string" ? body.requestId : undefined,
      routeClass,
      contextTags,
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

  if (action === "complete") {
    const denied = requireHubAuth(req, { surface: "ghostrelay:complete", requireInSecureMode: true })
    if (denied) return denied
    const provider = typeof body.provider === "string" ? body.provider : ""
    const allowed = new Set(["groq", "anthropic", "openrouter", "openai", "openai-compatible", "xai", "venice"])
    if (!allowed.has(provider)) {
      return NextResponse.json({ ok: false, error: "provider must be groq, anthropic, openrouter, openai, openai-compatible, xai, or venice", hold: HOLD, lattice_sync: false }, { status: 400 })
    }
    const privacy: PrivacyPolicy = body.privacy === "remote-ok" ? "remote-ok" : "local-only"
    const result = await ghostRelayHttpComplete({
      provider: provider as HttpAdapterKind,
      messages: Array.isArray(body.messages) ? (body.messages as { role: "system" | "user" | "assistant"; content: string }[]) : [],
      model: typeof body.model === "string" ? body.model : undefined,
      privacy,
      routeClass: typeof body.routeClass === "string" && ROUTE_CLASSES.includes(body.routeClass as RouteClass) ? (body.routeClass as RouteClass) : undefined,
      contextTags: Array.isArray(body.contextTags) ? body.contextTags.filter((t): t is string => typeof t === "string") : undefined,
    })
    return NextResponse.json({ ...result, hold: HOLD, lattice_sync: false })
  }

  return NextResponse.json({ ok: false, error: `unknown action ${action}`, hold: HOLD, lattice_sync: false }, { status: 400 })
}
