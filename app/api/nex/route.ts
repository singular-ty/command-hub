export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { HOLD, listNexTurns, runNexTurn } from "@/lib/nex"
import { ROUTE_CLASSES, type RouteClass } from "@/lib/ghostrelay"
import type { PrivacyPolicy } from "@/lib/compute-fabric/types"

/**
 * NEX agent API.
 * GET  — recent transcript (no image bytes)
 * POST — turn (requireHubAuth as-is). Destructive tools need a verified Commander token.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "nex:GET" })
  if (authDenied) return authDenied
  const limit = Number(new URL(req.url).searchParams.get("limit") || "50")
  return NextResponse.json({
    ok: true,
    turns: listNexTurns(Number.isFinite(limit) ? limit : 50),
    hold: HOLD,
    lattice_sync: false,
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "nex:turn", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "turn"
  if (action !== "turn") {
    return NextResponse.json({ ok: false, error: `unknown action ${action}`, hold: HOLD, lattice_sync: false }, { status: 400 })
  }
  const text = typeof body.text === "string" ? body.text.trim() : ""
  if (!text) {
    return NextResponse.json({ ok: false, error: "text required", hold: HOLD, lattice_sync: false }, { status: 400 })
  }
  const routeClassRaw = typeof body.routeClass === "string" ? body.routeClass.trim().toLowerCase().replace(/[ _]/g, "-") : undefined
  const turn = await runNexTurn({
    text,
    images: Array.isArray(body.images) ? body.images.filter((x): x is string => typeof x === "string") : undefined,
    privacy: body.privacy === "remote-ok" ? "remote-ok" : ("local-only" as PrivacyPolicy),
    routeClass: routeClassRaw && ROUTE_CLASSES.includes(routeClassRaw as RouteClass) ? (routeClassRaw as RouteClass) : undefined,
    contextTags: Array.isArray(body.contextTags) ? body.contextTags.filter((t): t is string => typeof t === "string") : undefined,
    modelPreference: typeof body.modelPreference === "string" ? body.modelPreference : undefined,
    tools: Array.isArray(body.tools) ? body.tools.filter((t): t is string => typeof t === "string") : undefined,
    commanderToken: typeof body.commanderToken === "string" ? body.commanderToken : undefined,
    requestId: typeof body.requestId === "string" ? body.requestId : undefined,
  })
  return NextResponse.json({ ok: !turn.error, turn, hold: HOLD, lattice_sync: false })
}
