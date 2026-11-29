export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { LEGAL_LIMITS, PHONE_PROVIDERS, PRIVACY_LIMITS, checkOutbound, jmpConfig, loadConsent, loadInbox, pollInbox, recordConsent, revokeConsent, sendSms, silentLinkStatus, type MsgKind } from "@/lib/phone-privacy"

/**
 * Phone privacy: Silent.link eSIM status, JMP.chat SMS for hub AI (consent/TCPA-guarded), honest limits.
 * GET  — providers, limits, Silent.link order status, JMP configured flag, consent list, inbox tail
 * POST — { action: "consent", number, kinds, written, method, timezone } | { action: "revoke", number }
 *        | { action: "check", to, kind, channel } | { action: "send", to, body, kind } | { action: "poll" }
 */

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "phone-privacy:GET" })
  if (denied) return denied
  const c = loadConsent()
  return NextResponse.json({
    providers: PHONE_PROVIDERS,
    privacyLimits: PRIVACY_LIMITS,
    legalLimits: LEGAL_LIMITS,
    silentLink: await silentLinkStatus(),
    jmp: { configured: !!jmpConfig(), voice: "PLANNED — needs a SIP user agent (JMP SIP account) + TTS/STT; not built" },
    consents: c.consents,
    outboundToday: c.outbound.filter((o) => o.at.startsWith(new Date().toISOString().slice(0, 10))).length,
    inbox: loadInbox().slice(-20).reverse(),
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "phone-privacy:POST" })
  if (denied) return denied
  let b: Record<string, unknown> = {}
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON" }, { status: 400 })
  }
  const action = String(b.action || "")
  const kind = (b.kind === "marketing" ? "marketing" : "informational") as MsgKind
  if (action === "consent") {
    const kinds = (Array.isArray(b.kinds) ? b.kinds : [b.kinds]).map(String) as MsgKind[]
    const r = recordConsent({ number: String(b.number || ""), kinds, written: b.written === true, method: String(b.method || ""), timezone: String(b.timezone || "") })
    return NextResponse.json(r, { status: r.ok ? 200 : 400 })
  }
  if (action === "revoke") return NextResponse.json({ ok: revokeConsent(String(b.number || "")) })
  if (action === "check") return NextResponse.json(checkOutbound({ to: String(b.to || ""), kind, channel: b.channel === "voice" ? "voice" : "sms" }))
  if (action === "send") {
    const r = await sendSms({ to: String(b.to || ""), body: String(b.body || ""), kind })
    return NextResponse.json(r, { status: r.ok ? 200 : r.status === "error" ? 502 : 409 })
  }
  if (action === "poll") return NextResponse.json(await pollInbox())
  return NextResponse.json({ ok: false, error: "action must be consent | revoke | check | send | poll" }, { status: 400 })
}
