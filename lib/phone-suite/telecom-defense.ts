/**
 * Telecom Defense Pack — DEFENSIVE ONLY. Documents how SS7/Diameter signalling abuse and leaked
 * telecom/host tooling work so the phone suite can detect and blunt them. No offensive signalling,
 * no SS7 access, no packet crafting — nothing here talks to a telecom core network.
 *
 * Live detectors (run on every Twilio webhook; inputs are fields Twilio actually sends):
 *  - caller-ID spoof gate: a call whose caller ID matches an operator number gets operator privileges
 *    ONLY with STIR/SHAKEN full attestation (StirVerstat = TN-Validation-Passed-A) or the operator
 *    DTMF PIN (PHONE_OPERATOR_PIN). Anything else is treated as a stranger + a "spoof-suspect" alert.
 *  - unrequested one-time codes: inbound SMS that looks like an OTP → alert (account-takeover,
 *    SIM-swap or SMS-interception precursor).
 *  - geography drift: a known caller's FromCountry/FromState changes → alert.
 *  - burst: > PHONE_BURST_MAX events from one number in 10 minutes → alert.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import { operatorNumbers } from "./memory"
import { envOf, nowOf, readJson, writeJson, type SuiteHooks } from "./store"

export type AlertKind = "spoof-suspect" | "otp-unrequested" | "geo-drift" | "burst" | "pin-failed"
export interface DefenseAlert {
  id: string
  at: string
  kind: AlertKind
  severity: "low" | "medium" | "high"
  number: string
  detail: string
}

interface DefenseBook {
  alerts: DefenseAlert[]
  geo: Record<string, string>
  events: Record<string, number[]>
}
const FILE = "defense.json"
const empty = (): DefenseBook => ({ alerts: [], geo: {}, events: {} })

function raise(book: DefenseBook, a: Omit<DefenseAlert, "id" | "at">, h?: SuiteHooks) {
  book.alerts.push({ id: crypto.randomBytes(6).toString("hex"), at: new Date(nowOf(h)).toISOString(), ...a })
  book.alerts = book.alerts.slice(-500)
}

export interface OperatorVerdict {
  claimsOperator: boolean
  verified: boolean
  via: "stir-shaken-A" | "pin" | null
  needPin: boolean
  attestation: string
}

/** Decide whether a voice caller is the operator (never trust caller ID alone). */
export function operatorGate(params: Record<string, string>, h?: SuiteHooks, pinDigits?: string): OperatorVerdict {
  const from = params.From || ""
  const claims = operatorNumbers(h).includes(from)
  const att = params.StirVerstat || "none"
  if (!claims) return { claimsOperator: false, verified: false, via: null, needPin: false, attestation: att }
  if (att === "TN-Validation-Passed-A") return { claimsOperator: true, verified: true, via: "stir-shaken-A", needPin: false, attestation: att }
  const pin = envOf(h).PHONE_OPERATOR_PIN?.trim() || ""
  if (pin && pinDigits) {
    const a = Buffer.from(pinDigits.replace(/\D/g, ""))
    const b = Buffer.from(pin)
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return { claimsOperator: true, verified: true, via: "pin", needPin: false, attestation: att }
  }
  return { claimsOperator: true, verified: false, via: null, needPin: !!pin, attestation: att }
}

/** Run the detectors for one webhook event; returns the alerts raised by this event. */
export function inspectEvent(kind: "voice" | "sms", params: Record<string, string>, h?: SuiteHooks, opts: { pinFailed?: boolean; operator?: OperatorVerdict } = {}): DefenseAlert[] {
  const book = readJson<DefenseBook>(FILE, empty(), h)
  const before = book.alerts.length
  const from = params.From || "unknown"
  const now = nowOf(h)
  // burst
  const win = (book.events[from] ?? []).filter((t) => now - t < 10 * 60_000)
  win.push(now)
  book.events[from] = win.slice(-100)
  const max = Number(envOf(h).PHONE_BURST_MAX || 8)
  if (win.length === max + 1) raise(book, { kind: "burst", severity: "medium", number: from, detail: `${win.length} ${kind} events in 10 min` }, h)
  // geography drift
  const geo = [params.FromCountry, params.FromState].filter(Boolean).join("/")
  if (geo) {
    const prev = book.geo[from]
    if (prev && prev !== geo) raise(book, { kind: "geo-drift", severity: "low", number: from, detail: `caller region changed ${prev} → ${geo} (number ported, roaming, or spoofed)` }, h)
    book.geo[from] = geo
  }
  // spoof gate
  if (kind === "voice" && opts.operator?.claimsOperator && !opts.operator.verified) {
    raise(book, { kind: "spoof-suspect", severity: "high", number: from, detail: `operator caller ID without full attestation (StirVerstat=${opts.operator.attestation}); treated as stranger` }, h)
  }
  if (opts.pinFailed) raise(book, { kind: "pin-failed", severity: "high", number: from, detail: "wrong operator PIN entered" }, h)
  // unrequested OTP
  if (kind === "sms") {
    const body = params.Body || ""
    if (/\b\d{4,8}\b/.test(body) && /(code|otp|verif|passcode|login|sign[- ]?in|2fa|one[- ]time)/i.test(body)) {
      raise(book, { kind: "otp-unrequested", severity: "high", number: from, detail: "a one-time code arrived on the AI line — if you did not request it, someone may be trying to take over an account tied to this number" }, h)
    }
  }
  writeJson(FILE, book, h)
  return book.alerts.slice(before)
}

export function listAlerts(h?: SuiteHooks): DefenseAlert[] {
  return readJson<DefenseBook>(FILE, empty(), h).alerts.slice(-100).reverse()
}

/** Threat model (study notes) — how each attack works and what this suite does about it. */
export const THREAT_MODEL = [
  {
    threat: "SS7 location tracking (MAP SendRoutingInfo / AnyTimeInterrogation / ProvideSubscriberInfo)",
    how: "A party with SS7 interconnect (rogue or abused roaming partner) asks the home network where a subscriber's SIM is; replies reveal the serving cell / MSC. Works against any SIM/eSIM on 2G/3G cores; 4G/5G use Diameter / HTTP/2 SBA with analogous messages.",
    exposure: "The Silent.link eSIM and any physical SIM. Not the Twilio/VoIP line itself (no SIM), but its PSTN leg reveals call metadata to carriers.",
    mitigation: "Keep the AI line on VoIP (no SIM to track). Put the operator's phone data on a roaming eSIM with an IMEI not tied to identity; prefer LTE/5G-only mode where the device allows; use a VPN for data. Carriers' SS7 firewalls (GSMA FS.11/FS.19) are the real fix — not controllable by a subscriber.",
  },
  {
    threat: "SS7 SMS interception (fake UpdateLocation / registering a rogue MSC)",
    how: "Attacker tells the HLR that the victim's SIM moved to a network they control, so SMS (incl. OTP codes) route to them.",
    exposure: "Any SMS-based 2FA tied to a phone number.",
    mitigation: "Never use SMS for sensitive data or 2FA; the suite refuses outbound SMS with codes/keys/addresses and alerts on unrequested inbound OTPs. Move accounts to TOTP / passkeys / hardware keys.",
  },
  {
    threat: "Call interception / redirection (MAP RegisterSS call forwarding, InsertSubscriberData)",
    how: "Attacker silently sets forwarding on the victim's line or reroutes calls through a controlled switch to record them.",
    exposure: "Mobile voice on SIMs. VoIP numbers: account-level forwarding if the provider account is compromised.",
    mitigation: "Twilio account: 2FA, API key (not master auth token) where possible, IP-scoped where supported; the hub never exposes forwarding controls. For confidential talk use E2E apps (Signal) — the PSTN is never confidential.",
  },
  {
    threat: "Caller-ID spoofing (SIP header forgery, unauthenticated PSTN origination)",
    how: "Attacker presents the operator's own number to an AI line hoping to get privileged answers.",
    exposure: "The AI line — real and the most practical attack against this suite.",
    mitigation: "Operator privileges require STIR/SHAKEN 'A' attestation or a DTMF PIN; otherwise the caller is a stranger and a spoof-suspect alert is raised.",
  },
  {
    threat: "SIM swap / port-out (social engineering of the carrier)",
    how: "Attacker convinces the carrier to move the number to their SIM, then receives calls and codes.",
    exposure: "Carrier numbers; VoIP numbers via account takeover.",
    mitigation: "Port-out PIN / number lock with every carrier; provider accounts on unique email + TOTP; the otp-unrequested and geo-drift alerts are early signals.",
  },
  {
    threat: "SIP trunk abuse (toll fraud, REGISTER brute force, SIPVicious-style scanning)",
    how: "Internet scanners hunt for open SIP endpoints and weak credentials to place premium-rate calls.",
    exposure: "Only if a SIP UA/PBX is exposed. This suite runs no public SIP listener.",
    mitigation: "If a SIP route is added later: SIP over TLS (5061) + SRTP only, no UDP 5060 exposure, strong per-device credentials, provider-side IP ACLs and spend caps, premium prefixes blocked (lib/caller already blocks NANP 900/976).",
  },
  {
    threat: "Leaked state tooling (Shadow Brokers 2016–2017 dumps)",
    how: "The public dumps were mainly firewall implants (e.g. EXTRABACON for Cisco ASA, EPICBANANA) and Windows SMB/RDP exploits (ETERNALBLUE family, used by WannaCry/NotPetya). A telecom-signalling (SS7) toolset in those dumps is NOT publicly confirmed — UNVERIFIED claims exist; treat them as such.",
    exposure: "The hosts and network gear that run the hub and any PBX, not the phone network itself.",
    mitigation: "Patch Windows (MS17-010 era fixes are ancient — keep current), SMBv1 off, no RDP/SMB on the internet, firewall/router firmware current. The hub binds loopback; the Twilio webhook path is exposed only through the path-filtering gate (scripts/phone-suite/webhook_gate.py).",
  },
  {
    threat: "Diameter / GTP abuse (4G/5G equivalents) and IMSI catchers",
    how: "Same goals as SS7 over newer protocols; fake base stations force downgrades to 2G to intercept.",
    exposure: "Any SIM/eSIM handset.",
    mitigation: "Disable 2G on Android 12+ (Settings › Network › Allow 2G off — GrapheneOS supports it); LTE/5G-only where possible; E2E apps for anything sensitive.",
  },
]
