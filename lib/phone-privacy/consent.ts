/**
 * Consent / TCPA guard for hub AI SMS + voice (G18, 2026-11-29).
 * Every automated outbound message or call must pass checkOutbound():
 *   1. recipient has an active consent record (marketing needs consent.written=true)
 *   2. recipient has not opted out (STOP & friends revoke instantly)
 *   3. recipient local time is 08:00–21:00 (timezone REQUIRED; unknown tz → blocked)
 *   4. daily outbound cap (PHONE_MAX_OUTBOUND_PER_DAY, default 25)
 *   5. the text carries an automated-sender disclosure + opt-out line (added by withDisclosure)
 * Ledger: PHONE_CONSENT_FILE or ./local-data/phone-consent.json (numbers + timestamps; no content).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export interface PhoneHooks {
  env?: Record<string, string | undefined>
  now?: () => number
  cwd?: string
}

export type MsgKind = "informational" | "marketing"

export interface ConsentRecord {
  number: string
  kinds: MsgKind[]
  written: boolean
  method: string
  timezone: string
  grantedAt: string
  revokedAt: string | null
}

export interface ConsentLedger {
  consents: ConsentRecord[]
  outbound: Array<{ number: string; at: string; channel: "sms" | "voice" }>
}

const STOP_WORDS = ["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "revoke", "opt out", "optout"]

function file(h?: PhoneHooks) {
  const env = h?.env ?? process.env
  return env.PHONE_CONSENT_FILE?.trim() || path.join(h?.cwd ?? process.cwd(), "local-data", "phone-consent.json")
}
const nowOf = (h?: PhoneHooks) => (h?.now ? h.now() : Date.now())

export function normalizeNumber(n: string): string | null {
  const digits = n.replace(/[^\d+]/g, "")
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits
  if (/^\d{10}$/.test(digits)) return `+1${digits}`
  if (/^1\d{10}$/.test(digits)) return `+${digits}`
  return null
}

export function loadConsent(h?: PhoneHooks): ConsentLedger {
  try {
    const j = JSON.parse(fs.readFileSync(file(h), "utf8")) as ConsentLedger
    return { consents: Array.isArray(j.consents) ? j.consents : [], outbound: Array.isArray(j.outbound) ? j.outbound : [] }
  } catch {
    return { consents: [], outbound: [] }
  }
}
function save(l: ConsentLedger, h?: PhoneHooks) {
  const p = file(h)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, p)
}

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export function recordConsent(input: { number: string; kinds: MsgKind[]; written: boolean; method: string; timezone: string }, h?: PhoneHooks): { ok: boolean; error?: string; record?: ConsentRecord } {
  const number = normalizeNumber(input.number)
  if (!number) return { ok: false, error: "number must be E.164 (+15551234567) or 10-digit US" }
  if (!validTimezone(input.timezone)) return { ok: false, error: "timezone must be an IANA zone like America/Los_Angeles" }
  if (!input.method || input.method.trim().length < 4) return { ok: false, error: "describe how consent was given (method)" }
  const kinds = (input.kinds || []).filter((k) => k === "informational" || k === "marketing")
  if (!kinds.length) return { ok: false, error: "kinds must include informational and/or marketing" }
  if (kinds.includes("marketing") && !input.written) return { ok: false, error: "marketing requires prior express WRITTEN consent" }
  const l = loadConsent(h)
  const rec: ConsentRecord = { number, kinds, written: !!input.written, method: input.method.trim().slice(0, 200), timezone: input.timezone, grantedAt: new Date(nowOf(h)).toISOString(), revokedAt: null }
  l.consents = l.consents.filter((c) => c.number !== number)
  l.consents.push(rec)
  save(l, h)
  return { ok: true, record: rec }
}

export function revokeConsent(number: string, h?: PhoneHooks): boolean {
  const n = normalizeNumber(number)
  if (!n) return false
  const l = loadConsent(h)
  const c = l.consents.find((x) => x.number === n && !x.revokedAt)
  if (!c) return false
  c.revokedAt = new Date(nowOf(h)).toISOString()
  save(l, h)
  return true
}

export function isStopMessage(body: string): boolean {
  const t = body.trim().toLowerCase().replace(/[.!]+$/, "")
  return STOP_WORDS.includes(t)
}

/** Inbound hook: STOP-like replies revoke immediately. Returns true when consent was revoked. */
export function handleInbound(from: string, body: string, h?: PhoneHooks): boolean {
  return isStopMessage(body) ? revokeConsent(from, h) : false
}

export function localHour(tz: string, at: number): number {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(at))
  return Number(s)
}

export interface OutboundDecision {
  allowed: boolean
  reasons: string[]
  number: string | null
}

export function checkOutbound(input: { to: string; kind: MsgKind; channel: "sms" | "voice" }, h?: PhoneHooks): OutboundDecision {
  const reasons: string[] = []
  const number = normalizeNumber(input.to)
  if (!number) return { allowed: false, reasons: ["invalid number"], number: null }
  const l = loadConsent(h)
  const c = l.consents.find((x) => x.number === number)
  const at = nowOf(h)
  if (!c) reasons.push("no consent on record for this number")
  else {
    if (c.revokedAt) reasons.push(`recipient opted out at ${c.revokedAt}`)
    if (!c.kinds.includes(input.kind)) reasons.push(`consent does not cover ${input.kind} messages`)
    if (input.kind === "marketing" && !c.written) reasons.push("marketing requires written consent")
    if (!validTimezone(c.timezone)) reasons.push("recipient timezone unknown")
    else {
      const hr = localHour(c.timezone, at)
      if (hr < 8 || hr >= 21) reasons.push(`outside 08:00–21:00 recipient local time (now ${hr}:00 ${c.timezone})`)
    }
  }
  const env = h?.env ?? process.env
  const cap = Number(env.PHONE_MAX_OUTBOUND_PER_DAY || 25)
  const day = new Date(at).toISOString().slice(0, 10)
  const sentToday = l.outbound.filter((o) => o.at.startsWith(day)).length
  if (sentToday >= cap) reasons.push(`daily outbound cap reached (${cap})`)
  return { allowed: reasons.length === 0, reasons, number }
}

export function noteOutbound(number: string, channel: "sms" | "voice", h?: PhoneHooks) {
  const l = loadConsent(h)
  l.outbound.push({ number, at: new Date(nowOf(h)).toISOString(), channel })
  l.outbound = l.outbound.slice(-2000)
  save(l, h)
}

export function withDisclosure(body: string, h?: PhoneHooks): string {
  const env = h?.env ?? process.env
  const who = (env.PHONE_SENDER_NAME || "S3v3n").slice(0, 40)
  const head = `[Automated message from ${who}'s assistant]`
  const tail = "Reply STOP to opt out."
  let b = body.trim()
  if (!b.startsWith(head)) b = `${head} ${b}`
  if (!/reply stop to opt out/i.test(b)) b = `${b} ${tail}`
  return b
}
