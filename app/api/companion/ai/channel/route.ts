export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const maxDuration = 300

import crypto from "node:crypto"
import { NextResponse } from "next/server"
import { companionTurn } from "@/lib/companion-ai/engine"
import { decide } from "@/lib/companion-ai/actions"
import { safeAudit } from "@/lib/companion-ai/permissions"
import { requireWebhookSecret } from "@/lib/security/webhook-secret"

/**
 * Companion control channel for the phone build (call / SMS → same brain + memory).
 * Auth: header `x-webhook-secret: <COMPANION_CHANNEL_TOKEN>` (or ?token=; >=16 chars, .env.local, shared only with the phone build).
 * POST { channel: "sms"|"call", from: "<caller id label>", text }
 *   → { ok, reply, pending:[{id, tool}] }   reply is plain text for TTS/SMS
 * Approvals by phone: text "APPROVE <actionId> <PIN>" or "DENY <actionId> <PIN>" (PIN = COMPANION_PHONE_PIN).
 * Grants can never be changed over this channel. The telephony itself lives in the phone build.
 */
function eq(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

export async function POST(req: Request) {
  const denied = requireWebhookSecret(req, "COMPANION_CHANNEL_TOKEN", "companion:ai:channel")
  if (denied) return denied
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const channel = b.channel === "call" ? "call" : "sms"
  const text = String(b.text ?? "").trim().slice(0, 2000)
  if (!text) return NextResponse.json({ ok: false, error: "text required" }, { status: 400 })
  const m = text.match(/^(APPROVE|DENY)\s+(act_[0-9a-f]+)\s+(\S+)\s*$/i)
  if (m) {
    const pin = process.env.COMPANION_PHONE_PIN?.trim()
    if (!pin || !eq(m[3], pin)) {
      safeAudit("channel_bad_pin", { channel })
      return NextResponse.json({ ok: false, reply: "PIN rejected." }, { status: 403 })
    }
    const r = await decide(m[2], m[1].toUpperCase() === "APPROVE", `phone:${channel}`)
    return NextResponse.json({ ok: Boolean(r), reply: r ? `${r.tool}: ${r.status}` : "No pending action with that id." })
  }
  const t = await companionTurn({ text, channel })
  const pending = t.actions.filter((x) => x.status === "pending").map((x) => ({ id: x.id, tool: x.tool }))
  const tail = pending.length ? `\nPending approval: ${pending.map((p) => `${p.tool} ${p.id}`).join(", ")}. Reply APPROVE <id> <PIN>.` : ""
  return NextResponse.json({ ok: t.ok, reply: (t.ok ? t.reply : `Model error: ${t.error}`) + tail, pending, model: t.model })
}
