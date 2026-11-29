/**
 * The AI phone line (Twilio Programmable Voice + Messaging). Reuses lib/caller for X-Twilio-Signature
 * validation, E.164 normalisation, the do-not-call list and HMAC confirm tokens, and
 * lib/phone-privacy for the consent / TCPA guard (consent on record, 08–21 recipient-local, daily cap,
 * STOP revocation, automated-sender disclosure).
 *
 * Turn loop (no extra media server needed): <Play|Say> reply → <Record> caller (≤ 20 s, 2 s silence)
 * → POST /api/phone-suite/twilio/turn → download recording → prosody + Whisper → brain → TTS → TwiML.
 * Outbound calls/SMS need: Twilio configured, an operator confirm token (one-time, 2 min), policy
 * check (DNC, one active call, daily cap) and the consent/TCPA guard.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import * as C from "@/lib/caller"
import { checkOutbound, noteOutbound, withDisclosure } from "@/lib/phone-privacy"
import { envOf, type SuiteHooks } from "./store"

export function lineConfigured(h?: SuiteHooks): { voice: boolean; sms: boolean; missing: string[] } {
  const env = envOf(h)
  const missing = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "PUBLIC_BASE_URL"].filter((k) => !env[k]?.trim())
  return { voice: missing.length === 0, sms: missing.length === 0 && env.PHONE_SMS_ENABLED === "1", missing }
}

export function publicBase(h?: SuiteHooks): string {
  return (envOf(h).PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "")
}

export const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c] || c)

export function disclosure(h?: SuiteHooks): string {
  const env = envOf(h)
  const name = env.PHONE_ASSISTANT_NAME?.trim() || "the Command Hub companion"
  return `Hi, this is ${name}, an AI assistant. This call is not recorded by the hub; the audio of each turn is transcribed and then deleted.`
}

/** Reply TwiML: say/play the reply, then record the caller's next turn (or hang up). */
export function replyTwiml(opts: { playUrl?: string; say?: string; hangup?: boolean; turnUrl: string; gatherPin?: boolean }): string {
  const speak = opts.playUrl ? `<Play>${xml(opts.playUrl)}</Play>` : opts.say ? `<Say voice="Polly.Joanna-Neural">${xml(opts.say)}</Say>` : ""
  if (opts.hangup) return `<?xml version="1.0" encoding="UTF-8"?><Response>${speak}<Hangup/></Response>`
  if (opts.gatherPin)
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="dtmf" numDigits="8" finishOnKey="#" timeout="8" action="${xml(opts.turnUrl)}" method="POST">${speak}</Gather><Redirect method="POST">${xml(opts.turnUrl)}</Redirect></Response>`
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${speak}<Record maxLength="20" timeout="2" playBeep="false" trim="trim-silence" action="${xml(opts.turnUrl)}" method="POST"/><Say voice="Polly.Joanna-Neural">I didn't catch anything. Goodbye.</Say><Hangup/></Response>`
}

export function smsTwiml(body: string | null): string {
  return body ? `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${xml(body)}</Message></Response>` : `<?xml version="1.0" encoding="UTF-8"?><Response/>`
}

/** Verify X-Twilio-Signature for a Twilio webhook (delegates to lib/caller). Recognised by the route-auth inventory. */
export async function readTwilioWebhook(req: Request, h?: SuiteHooks): Promise<{ ok: boolean; params: Record<string, string>; url: URL }> {
  const url = new URL(req.url)
  const text = await req.text()
  const params: Record<string, string> = {}
  // The webhook gate re-encodes Twilio's form body as JSON {"params":{…}} so the pinned CSRF gate
  // (form bodies refused on /api/*) stays untouched; the signature is still checked over these params.
  if ((req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    try {
      const j = JSON.parse(text) as { params?: Record<string, unknown> }
      for (const [k, v] of Object.entries(j.params ?? {})) if (typeof v === "string") params[k] = v
    } catch {
      return { ok: false, params, url }
    }
  } else for (const [k, v] of new URLSearchParams(text)) params[k] = v
  const sig = req.headers.get("x-twilio-signature") || ""
  const full = `${publicBase(h)}${url.pathname}${url.search}`
  return { ok: !!publicBase(h) && C.validateTwilioSignature(full, params, sig), params, url }
}

/** @deprecated alias kept for tests */
export const readWebhook = readTwilioWebhook

async function twilioRest(pathname: string, form: Array<[string, string]>, h?: SuiteHooks): Promise<Record<string, unknown>> {
  const env = envOf(h)
  const sid = env.TWILIO_ACCOUNT_SID!.trim()
  const auth = Buffer.from(`${sid}:${env.TWILIO_AUTH_TOKEN!.trim()}`).toString("base64")
  const body = new URLSearchParams()
  for (const [k, v] of form) body.append(k, v)
  const f = h?.fetchImpl ?? fetch
  const r = await f(`https://api.twilio.com/2010-04-01/Accounts/${sid}${pathname}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(15_000),
  })
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) throw new Error(`Twilio ${r.status}: ${String(j.message || "error").slice(0, 200)}`)
  return j
}

/** Download a Twilio recording as WAV (auth required; recordings can lag a moment → retries). */
export async function fetchRecording(recordingUrl: string, h?: SuiteHooks): Promise<Uint8Array> {
  if (!/^https:\/\/api\.twilio\.com\//.test(recordingUrl)) throw new Error("recording URL is not api.twilio.com")
  const env = envOf(h)
  const auth = Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")
  const f = h?.fetchImpl ?? fetch
  for (let i = 0; i < 4; i++) {
    const r = await f(`${recordingUrl}.wav`, { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(8000) })
    if (r.ok) return new Uint8Array(await r.arrayBuffer())
    await new Promise((res) => setTimeout(res, 400 * (i + 1)))
  }
  throw new Error("recording not available")
}

/** Delete the recording at Twilio after transcription (the hub keeps text only). */
export async function deleteRecording(recordingSid: string, h?: SuiteHooks): Promise<void> {
  if (!/^RE[a-f0-9]{32}$/.test(recordingSid)) return
  const env = envOf(h)
  const sid = env.TWILIO_ACCOUNT_SID!.trim()
  const auth = Buffer.from(`${sid}:${env.TWILIO_AUTH_TOKEN!.trim()}`).toString("base64")
  const f = h?.fetchImpl ?? fetch
  await f(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Recordings/${recordingSid}.json`, { method: "DELETE", headers: { Authorization: `Basic ${auth}` } }).catch(() => {})
}

// ------------------------------------------------------------ sensitive-content guard (SMS)

const SENSITIVE: Array<[RegExp, string]> = [
  [/\b\d{4,8}\b.*\b(code|otp|passcode|verification)\b|\b(code|otp|passcode|verification)\b.*\b\d{4,8}\b/i, "one-time code"],
  [/\b(?:\d[ -]?){13,19}\b/, "card-like number"],
  [/\b\d{3}-\d{2}-\d{4}\b/, "SSN-like number"],
  [/\b(password|passwd|passphrase|api[_ -]?key|secret|seed phrase|mnemonic|private key)\b/i, "credential word"],
  [/\b[48][0-9AB][1-9A-HJ-NP-Za-km-z]{93}\b/, "Monero address"],
  [/\b(bc1|[13])[a-zA-HJ-NP-Z0-9]{25,62}\b/, "Bitcoin address"],
  [/\b(sk|pk|xai|ghp|gho|AKIA)[-_A-Za-z0-9]{16,}\b/, "token-like string"],
]
export function sensitiveFindings(body: string): string[] {
  return SENSITIVE.filter(([re]) => re.test(body)).map(([, what]) => what)
}

// ------------------------------------------------------------ outbound

export function prepareOutbound(to: string, purpose: string, channel: "voice" | "sms", h?: SuiteHooks) {
  const n = C.normalizeNumber(to)
  if (!n.ok) return { ok: false as const, error: n.error }
  const guard = checkOutbound({ to: n.number, kind: "informational", channel }, h)
  const pol = C.policyCheck(n.number, true)
  const reasons = [...guard.reasons, ...(pol.ok ? [] : [pol.error || "policy"])]
  if (reasons.length) return { ok: false as const, error: "blocked", reasons }
  const t = C.issueConfirmToken(n.number, `${channel}:${purpose}`)
  return { ok: true as const, number: n.number, confirmToken: t.token, expiresAt: t.expiresAt, note: "Operator must confirm within 2 minutes (one-time token)." }
}

export async function placeCall(to: string, purpose: string, confirmToken: string, h?: SuiteHooks) {
  const cfg = lineConfigured(h)
  if (!cfg.voice) return { ok: false, status: "not_configured", missing: cfg.missing }
  const n = C.normalizeNumber(to)
  if (!n.ok) return { ok: false, status: "invalid", error: n.error }
  const v = C.verifyConfirmToken(confirmToken, n.number, `voice:${purpose}`)
  if (!v.ok) return { ok: false, status: "unconfirmed", error: v.error }
  const guard = checkOutbound({ to: n.number, kind: "informational", channel: "voice" }, h)
  if (!guard.allowed) return { ok: false, status: "blocked", reasons: guard.reasons }
  const base = publicBase(h)
  const tw = await twilioRest("/Calls.json", [
    ["To", n.number],
    ["From", envOf(h).TWILIO_FROM_NUMBER!.trim()],
    ["Url", `${base}/api/phone-suite/twilio/voice?dir=out`],
    ["Method", "POST"],
    ["Timeout", "30"],
    ["TimeLimit", String(Math.min(Number(envOf(h).PHONE_MAX_CALL_SECONDS || 600), 1800))],
  ], h)
  noteOutbound(n.number, "voice", h)
  return { ok: true, status: String(tw.status || "queued"), sid: String(tw.sid || "") }
}

export async function sendText(to: string, body: string, confirmToken: string, h?: SuiteHooks) {
  const cfg = lineConfigured(h)
  if (!cfg.sms) return { ok: false, status: "not_configured", missing: cfg.voice ? ["PHONE_SMS_ENABLED=1 (after toll-free / 10DLC registration)"] : cfg.missing }
  const n = C.normalizeNumber(to)
  if (!n.ok) return { ok: false, status: "invalid", error: n.error }
  const v = C.verifyConfirmToken(confirmToken, n.number, `sms:${body.slice(0, 200)}`)
  if (!v.ok) return { ok: false, status: "unconfirmed", error: v.error }
  const bad = sensitiveFindings(body)
  if (bad.length) return { ok: false, status: "blocked", reasons: bad.map((b) => `sensitive content over SMS refused: ${b}`) }
  const guard = checkOutbound({ to: n.number, kind: "informational", channel: "sms" }, h)
  if (!guard.allowed) return { ok: false, status: "blocked", reasons: guard.reasons }
  const text = withDisclosure(body.slice(0, 600), h)
  const tw = await twilioRest("/Messages.json", [["To", n.number], ["From", envOf(h).TWILIO_FROM_NUMBER!.trim()], ["Body", text]], h)
  noteOutbound(n.number, "sms", h)
  return { ok: true, status: String(tw.status || "queued"), sid: String(tw.sid || ""), text }
}
