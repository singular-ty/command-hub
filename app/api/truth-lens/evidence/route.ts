/**
 * Evidence grading (kernel §7, §21, §27) via scripts/truth-lens/hub_bridge.py — Python stays the rule source.
 * GET  → taxonomy (11 states, evidential/interpretive split, absence vocabulary, confidence scales, source tiers)
 * POST { old?, new, new_source?, confidence?(0–1), url?, kind? } → ALLOWED / BLOCKED: SILENT PROMOTION + tier
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { bridge } from "@/lib/truth-lens/runner"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  const r = await bridge("taxonomy")
  return NextResponse.json(r, { status: r.ok ? 200 : 502 })
}

export async function POST(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  let b: Record<string, unknown>
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "JSON body required" }, { status: 400 })
  }
  const arg: Record<string, unknown> = {}
  for (const k of ["old", "new", "kind", "url"]) if (typeof b[k] === "string") arg[k] = String(b[k]).slice(0, 500)
  if (typeof b.new_source === "boolean") arg.new_source = b.new_source
  if (typeof b.confidence === "number") arg.confidence = b.confidence
  if (!arg.new) return NextResponse.json({ ok: false, error: "new state required" }, { status: 400 })
  const r = await bridge("grade", arg)
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
