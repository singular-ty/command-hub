/**
 * Phone/voice suite as hub marketplace add-ins. Each add-in = a module.json (modules/<id>/), a route,
 * a one-command host installer (scripts/addins/install.sh <id>) and a readiness check the hub can run
 * from inside its container (env + reachability only — it never shells out from a web request).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { lineConfigured } from "./line"
import { envOf, type SuiteHooks } from "./store"
import { sttStatus } from "./stt"
import { ttsConfigured } from "./tts"

export interface AddinCheck {
  id: string
  name: string
  route: string
  install: string
  status: "ready" | "partial" | "not-installed"
  checks: Array<{ name: string; ok: boolean; detail?: string }>
}

export const ADDINS = [
  { id: "voice-pipeline", name: "Voice Pipeline (Whisper STT · ElevenLabs TTS · prosody)", route: "/ai/voice?tab=phone#voice" },
  { id: "phone-line", name: "AI Phone Line (Twilio voice + SMS, consent/TCPA guard)", route: "/ai/voice?tab=phone#line" },
  { id: "telecom-defense-pack", name: "Telecom Defense Pack (SS7 threat model, spoof gate, OTP alerts)", route: "/ai/voice?tab=phone#defense" },
  { id: "esim-assessor", name: "eSIM Assessor (Silent.link status + feasibility)", route: "/ai/voice?tab=phone#esim" },
  { id: "xmr-checkout", name: "XMR Checkout (XMR direct → swap → pay)", route: "/ai/voice?tab=phone#pay" },
] as const

export async function checkAddins(h?: SuiteHooks): Promise<AddinCheck[]> {
  const env = envOf(h)
  const stt = await sttStatus(h)
  const line = lineConfigured(h)
  const out: AddinCheck[] = []
  const mk = (id: string, checks: AddinCheck["checks"]): AddinCheck => {
    const a = ADDINS.find((x) => x.id === id)!
    const okN = checks.filter((c) => c.ok).length
    return { id, name: a.name, route: a.route, install: `bash scripts/addins/install.sh ${id}`, status: okN === checks.length ? "ready" : okN > 0 ? "partial" : "not-installed", checks }
  }
  out.push(mk("voice-pipeline", [
    { name: "faster-whisper sidecar", ok: stt.state === "ready", detail: stt.state },
    { name: "ELEVENLABS_API_KEY", ok: ttsConfigured(h) },
    { name: "prosody engine (built-in)", ok: true },
  ]))
  out.push(mk("phone-line", [
    { name: "Twilio credentials + PUBLIC_BASE_URL", ok: line.voice, detail: line.missing.join(", ") || "set" },
    { name: "operator numbers", ok: !!env.PHONE_OPERATOR_NUMBERS?.trim() },
    { name: "operator PIN (spoof fallback)", ok: !!env.PHONE_OPERATOR_PIN?.trim() },
    { name: "SMS enabled (after toll-free/10DLC)", ok: line.sms },
  ]))
  out.push(mk("telecom-defense-pack", [{ name: "detectors (built-in)", ok: true }, { name: "operator numbers to protect", ok: !!env.PHONE_OPERATOR_NUMBERS?.trim() }]))
  out.push(mk("esim-assessor", [{ name: "SILENTLINK_ORDER_TOKEN", ok: !!env.SILENTLINK_ORDER_TOKEN?.trim() }, { name: "feasibility report (built-in)", ok: true }]))
  out.push(mk("xmr-checkout", [{ name: "MONERO_WALLET_RPC_URL", ok: !!env.MONERO_WALLET_RPC_URL?.trim() }, { name: "checkout planner (built-in)", ok: true }]))
  return out
}
