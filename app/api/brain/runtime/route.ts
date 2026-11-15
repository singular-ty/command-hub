export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getBrainRuntime, HOLD } from "@/lib/brain-hemisphere"

/**
 * /api/brain/runtime — in-process TypeScript brain-hemisphere runtime (no JVM needed).
 * GET  → dashboard snapshot (pool, metrics, decisions, events, lanes, pulse)
 * POST → { action: ask|teach|confirm|forget|status|post_task|store_symbol|recall|schedule|pulse|lanes|smoke, ... }
 * The Kotlin canonical engine stays reachable at /api/brain (jar bridge).
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 */

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "brain", requireInSecureMode: true })
  if (denied) return denied
  const rt = getBrainRuntime()
  return NextResponse.json({ ok: true, ...(await rt.snapshot()) })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "brain", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "json_body_required", hold: HOLD, lattice_sync: false }, { status: 400 })
  }
  if (typeof body.query === "string" && body.query.length > 4000) {
    return NextResponse.json({ ok: false, error: "query_too_long", hold: HOLD, lattice_sync: false }, { status: 413 })
  }
  try {
    const res = await getBrainRuntime().handle(body as never)
    const status = res.ok ? 200 : res.state === "model_unavailable" ? 503 : res.error === "unknown_action" ? 400 : 200
    return NextResponse.json(res, { status })
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e), hold: HOLD, lattice_sync: false, engine: "ts-port" },
      { status: 500 },
    )
  }
}
