export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { handleAssistantMessage, predictForUser } from "@/lib/companion-assistant/assistant"
import { forgetUser, readConsent, setConsent, storageSummary, type Channel } from "@/lib/companion-assistant/consent"
import { explain, getKnowledgeIndex } from "@/lib/companion-assistant/knowledge"

/**
 * Companion Assistant API (Phase 1). Every method requires hub auth (fails closed).
 *
 * GET                                  status: knowledge source counts, this user's consent + local storage
 * POST { action: "message", text, channel?: "chat"|"console"|"voice", commanderToken?, privacy?, tzOffsetMinutes? }
 * POST { action: "consent", learn?, voice?, storeText? }   only literal true opts in
 * POST { action: "predict", tzOffsetMinutes? }
 * POST { action: "explain", query }
 * POST { action: "forget" }                                deletes this user's local profile
 *
 * User id: header x-companion-user or body.userId (default "operator"); stored only as a sha256 prefix.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

const HOLD = "HOLD_VYRNA_UNSYNC" as const

function userFrom(req: Request, body?: Record<string, unknown>): string {
  const h = req.headers.get("x-companion-user")
  const b = body && typeof body.userId === "string" ? body.userId : null
  return (h || b || "operator").slice(0, 128)
}

function json(data: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...data, hold: HOLD, lattice_sync: false }, { status })
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "companion:assistant", requireInSecureMode: true })
  if (denied) return denied
  const userId = userFrom(req)
  const idx = getKnowledgeIndex()
  const storage = storageSummary(userId)
  return json({
    ok: true,
    knowledge: { counts: idx.counts, missingSources: idx.missingSources, builtAt: idx.builtAt },
    consent: readConsent(userId),
    storage: { exists: storage.exists, events: storage.events, bytes: storage.bytes },
    defaults: { learn: false, voice: false, storeText: false },
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "companion:assistant", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "message"
  const userId = userFrom(req, body)
  const tz = typeof body.tzOffsetMinutes === "number" && Number.isFinite(body.tzOffsetMinutes) ? body.tzOffsetMinutes : 0

  if (action === "message") {
    const text = typeof body.text === "string" ? body.text.trim() : ""
    if (!text) return json({ ok: false, error: "text required" }, 400)
    if (text.length > 4000) return json({ ok: false, error: "text too long (max 4000)" }, 413)
    const channel: Channel = body.channel === "console" || body.channel === "voice" ? body.channel : "chat"
    const r = await handleAssistantMessage({
      userId,
      text,
      channel,
      commanderToken: typeof body.commanderToken === "string" ? body.commanderToken : null,
      privacy: body.privacy === "remote-ok" ? "remote-ok" : "local-only",
      tzOffsetMinutes: tz,
    })
    return json({ ...r })
  }

  if (action === "consent") {
    const c = setConsent(userId, { learn: body.learn, voice: body.voice, storeText: body.storeText })
    return json({ ok: true, consent: c })
  }

  if (action === "predict") {
    return json({ ok: true, prediction: predictForUser(userId, tz) })
  }

  if (action === "explain") {
    const q = typeof body.query === "string" ? body.query.trim() : ""
    if (!q) return json({ ok: false, error: "query required" }, 400)
    const ex = explain(getKnowledgeIndex(), q)
    return json({ ok: ex.found, explanation: ex })
  }

  if (action === "forget") {
    const f = forgetUser(userId)
    return json({ ok: true, deleted: f.deleted })
  }

  return json({ ok: false, error: `unknown action ${action}` }, 400)
}
