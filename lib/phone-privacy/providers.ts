/**
 * Phone/SMS privacy providers — capability matrix (researched 2026-11-29 on official pages).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export interface PhoneProvider {
  id: "silentlink" | "jmp" | "mysudo" | "hushed"
  name: string
  role: string
  number: string
  smsIn: boolean
  smsOut: boolean
  voiceIn: boolean
  voiceOut: boolean
  api: string
  pay: string
  kyc: string
  hubUse: "eSIM data + inbound activation SMS (on the phone)" | "AI SMS + SIP voice (hub)" | "manual app only" | "none"
  source: string
}

export const PHONE_PROVIDERS: PhoneProvider[] = [
  {
    id: "silentlink",
    name: "Silent.link",
    role: "Anonymous roaming eSIM (data) + optional US/UK number",
    number: "US.PLUS: US +1 number, leased yearly ($88 first year in bulk table)",
    smsIn: true,
    smsOut: false,
    voiceIn: true,
    voiceOut: false,
    api: "Public order API only (create order / top-up / renew / GET order JSON: plan, msisdn, balance, expiry). No SMS or voice API, no SIP.",
    pay: "BTC, Lightning, XMR/USDT/altcoins",
    kyc: "none, not even email",
    hubUse: "eSIM data + inbound activation SMS (on the phone)",
    source: "https://silent.link/ · https://silent.link/faq · https://silent.link/bulk · /api-docs/swagger-public.json",
  },
  {
    id: "jmp",
    name: "JMP.chat",
    role: "US/Canada number over XMPP (SMS/MMS) + SIP account for calls",
    number: "US/CA number, $4.99/mo incl. unlimited SMS/MMS + 120 min",
    smsIn: true,
    smsOut: true,
    voiceIn: true,
    voiceOut: true,
    api: "No HTTP API: SMS = XMPP messages to +1NUMBER@cheogram.com; SIP account for outbound calls; inbound calls can be forwarded to any SIP URI. SMS over SIP not supported. SIP calls are NOT encrypted.",
    pay: "XMR, BTC, BCH, ETH, card",
    kyc: "none documented",
    hubUse: "AI SMS + SIP voice (hub)",
    source: "https://jmp.chat/faq · https://jmp.chat/privacy",
  },
  {
    id: "mysudo",
    name: "MySudo",
    role: "Compartmentalised numbers in an app",
    number: "app numbers (US/CA/UK)",
    smsIn: true,
    smsOut: true,
    voiceIn: true,
    voiceOut: true,
    api: "none documented",
    pay: "cards only (no crypto)",
    kyc: "app-store/payment identity",
    hubUse: "manual app only",
    source: "https://support.mysudo.com/hc/en-us/articles/57495351697435",
  },
  {
    id: "hushed",
    name: "Hushed",
    role: "Second-line app",
    number: "app numbers",
    smsIn: true,
    smsOut: true,
    voiceIn: true,
    voiceOut: true,
    api: "none documented",
    pay: "card, Bitcoin (some regions)",
    kyc: "none documented",
    hubUse: "manual app only",
    source: "https://support.hushed.com/hc/en-us/articles/4408711376653",
  },
]

export const PRIVACY_LIMITS = [
  "Carrier metadata: the roaming carrier and the number provider still see who you text/call, when, and for how long. SMS and normal calls are not end-to-end encrypted.",
  "Device IDs: the IMEI of the phone travels with the eSIM; reusing a phone links identities across SIMs.",
  "The other party sees your number and keeps their own records; content you send is theirs too.",
  "Voice content over the phone network (and over JMP's SIP leg) can be recorded by carriers or lawful intercept.",
  "Payment privacy (XMR) hides the payment, not the usage pattern or network location (use a VPN/Tor for the data path).",
  "Silent.link numbers receive SMS only (no outbound texts, no legacy voice) — fine for activation codes, not for an outbound AI agent.",
]

export const LEGAL_LIMITS = [
  "US TCPA + FCC 24-17 (Feb 2024): AI-generated voices are 'artificial or prerecorded voice'. Calls need the called party's prior express consent; telemarketing needs prior express WRITTEN consent, identification and an opt-out.",
  "Automated texts are treated like calls under the TCPA: consent first, honor STOP immediately (FCC revocation rules; 2026 update effective 2026-11-25).",
  "Calling hours: 8 am–9 pm in the recipient's local time for telemarketing (47 CFR 64.1200(c)(1)); the hub applies it to every automated call/text.",
  "Some states (e.g. two-party-consent states) require consent to record calls; the hub does not record calls.",
  "Not legal advice — the hub's guard is conservative but you remain responsible for compliance.",
]
