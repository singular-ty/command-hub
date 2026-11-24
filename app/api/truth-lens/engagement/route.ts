/**
 * ENGAGEMENT_ONLY UA / client-hint option — gate status and gate CHECK only. Nothing here sends a request,
 * and the hub's own research path never uses the option.
 * GET  → present?, stage-1 flag, ladder, hub engagement scopes
 * POST { scopeId, target, attestation, glyphToken? } → the Python ladder verdict against that hub scope (lib/offsec/scope-ladder).
 * Strict glyph attestation is the default (t967u): the typed phrase alone is refused; a priest-signed AXA1 token is required.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listScopes } from "@/lib/offsec/scope-ladder"
import { bridge } from "@/lib/truth-lens/runner"

const SURFACE = "truth-lens-engagement"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const r = await bridge("engagement")
  return NextResponse.json({
    ...r,
    scopes: listScopes().map((s) => ({ id: s.id, name: s.name, active: s.active, startsAt: s.startsAt, endsAt: s.endsAt })),
  })
}

export async function POST(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  let b: Record<string, unknown>
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "JSON body required" }, { status: 400 })
  }
  const scope = listScopes().find((s) => s.id === b.scopeId) || null
  const r = await bridge("engagement", {
    check: true,
    scope,
    target: typeof b.target === "string" ? b.target.slice(0, 300) : "",
    attestation: typeof b.attestation === "string" ? b.attestation.slice(0, 500) : "",
    glyph_token: typeof b.glyphToken === "string" && b.glyphToken.startsWith("AXA1·") ? b.glyphToken.slice(0, 600) : "",
  })
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
