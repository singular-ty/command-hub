export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { recordConsent, type MsgKind } from "@/lib/phone-privacy"
import {
  ACCOUNT_PLAN, ENV_VARS, ESIM_VERDICT, FUNDING_VERDICT, TELEPHONY, THREAT_MODEL,
  checkAddins, forgetCaller, lineConfigured, listAlerts, listCallers, placeCall, planCheckout,
  prepareOutbound, rateArm, sendText, sttStatus, ttsConfigured, tuningReport, vendorList,
} from "@/lib/phone-suite"

/**
 * /api/phone-suite — AI phone + voice suite (hub token required).
 * GET  → add-in readiness, provider comparison, account/funding plan, env var NAMES with set/unset
 *        (never values), eSIM verdict, telecom threat model, defense alerts, callers, voice-tuning stats.
 * POST → { action:"consent", number, timezone, method }        record the recipient's consent (informational)
 *        { action:"prepare", channel:"voice"|"sms", to, purpose } → one-time confirm token (2 min)
 *        { action:"call", to, purpose, confirmToken }           AI calls the number (consent + TCPA + DNC)
 *        { action:"sms", to, body, confirmToken }               AI texts (sensitive-content guard)
 *        { action:"rate", label, arm, stars }                   operator rating → voice tuning
 *        { action:"forget", number }                            delete a caller's memory
 *        { action:"checkout", vendor, invoiceUsd }              pay-vendor plan (XMR direct → swap → card)
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

function envPresence() {
  const out: Record<string, Record<string, boolean>> = {}
  for (const [group, keys] of Object.entries(ENV_VARS)) {
    out[group] = Object.fromEntries(keys.map((k) => [k, !!process.env[k]?.trim()]))
  }
  return out
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "phone-suite:GET", requireInSecureMode: true })
  if (denied) return denied
  const [addins, stt] = await Promise.all([checkAddins(), sttStatus()])
  return NextResponse.json({
    ok: true,
    ...H,
    addins,
    line: lineConfigured(),
    stt,
    tts: { configured: ttsConfigured(), state: ttsConfigured() ? "configured" : "PLANNED — set ELEVENLABS_API_KEY in .env.local" },
    telephony: TELEPHONY,
    accountPlan: ACCOUNT_PLAN,
    funding: FUNDING_VERDICT,
    env: envPresence(),
    esim: ESIM_VERDICT,
    threatModel: THREAT_MODEL,
    alerts: listAlerts(),
    callers: listCallers(),
    tuning: tuningReport(),
    vendors: vendorList(),
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "phone-suite:POST", requireInSecureMode: true })
  if (denied) return denied
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!b) return NextResponse.json({ ok: false, error: "json_body_required" }, { status: 400 })
  const action = String(b.action || "")
  try {
    switch (action) {
      case "consent": {
        const r = recordConsent({ number: String(b.number || ""), kinds: ["informational" as MsgKind], written: b.written === true, method: String(b.method || "operator-entered"), timezone: String(b.timezone || "") })
        return NextResponse.json(r, { status: r.ok ? 200 : 400 })
      }
      case "prepare": {
        const channel = b.channel === "sms" ? "sms" : "voice"
        const r = prepareOutbound(String(b.to || ""), String(b.purpose || "").slice(0, 200), channel)
        return NextResponse.json(r, { status: r.ok ? 200 : 409 })
      }
      case "call": {
        const r = await placeCall(String(b.to || ""), String(b.purpose || "").slice(0, 200), String(b.confirmToken || ""))
        return NextResponse.json(r, { status: r.ok ? 200 : r.status === "not_configured" ? 503 : 409 })
      }
      case "sms": {
        const r = await sendText(String(b.to || ""), String(b.body || ""), String(b.confirmToken || ""))
        return NextResponse.json(r, { status: r.ok ? 200 : r.status === "not_configured" ? 503 : 409 })
      }
      case "rate":
        return NextResponse.json(rateArm(String(b.label || ""), String(b.arm || ""), Number(b.stars)))
      case "forget":
        return NextResponse.json({ ok: forgetCaller(String(b.number || "")) })
      case "checkout": {
        const r = planCheckout(String(b.vendor || ""), Number(b.invoiceUsd))
        return NextResponse.json(r, { status: "error" in r ? 400 : 200 })
      }
      default:
        return NextResponse.json({ ok: false, error: "action must be consent | prepare | call | sms | rate | forget | checkout" }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message.slice(0, 300) }, { status: 502 })
  }
}
