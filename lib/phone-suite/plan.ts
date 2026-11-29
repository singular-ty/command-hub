/**
 * Telephony provider comparison + the account / funding plan, with prices read 2026-11-29 from the
 * linked pages (UNVERIFIED where marked). Shown on /phone-voice and in docs/PHONE_SUITE.md.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface TelephonyOption {
  id: string
  name: string
  voiceApi: boolean
  smsApi: boolean
  aiAutomationAllowed: "yes" | "no" | "with-registration"
  xmr: "yes" | "no"
  kyc: string
  monthly: string
  usage: string
  verdict: string
  source: string
}

export const TELEPHONY: TelephonyOption[] = [
  {
    id: "silentlink",
    name: "Silent.link eSIM (DATA.PLUS / US.PLUS)",
    voiceApi: false,
    smsApi: false,
    aiAutomationAllowed: "no",
    xmr: "yes",
    kyc: "none, no email",
    monthly: "DATA.PLUS $9 one-off ($4 eSIM + $5 balance); US.PLUS $98/yr (incl. $5 balance)",
    usage: "data from $0.83/GB EU, $1.60/GB US (AT&T; other US networks far higher); US.PLUS inbound SMS $0.045 each",
    verdict: "Confirmed NO call/SMS API (public API = order status/top-up only), no outbound SMS, no legacy voice. Use for the operator phone's private DATA, not for the AI line.",
    source: "https://silent.link/ (2026-11-29); cryptoesim.net review Sep 2026; nadanada.me 2026-11-05",
  },
  {
    id: "jmp",
    name: "JMP.chat",
    voiceApi: true,
    smsApi: true,
    aiAutomationAllowed: "no",
    xmr: "yes",
    kyc: "none documented",
    monthly: "$4.99/mo (unlimited SMS/MMS + $1.044 calling credit ≈ 120 US min)",
    usage: "inbound calls $0.0087/min; US outbound ≈ $0.0087/min",
    verdict: "JMP FAQ: 'no automations, marketing, or campaigns' on its P2P routes. An AI answering/texting on a JMP number breaks their terms — keep JMP as YOUR private human number, not the AI line (unless JMP support approves a personal-assistant use in writing). SMS = XMPP only; voice = SIP account.",
    source: "https://jmp.chat/faq ; https://jmp.chat/pricing/USD (2026-11-29)",
  },
  {
    id: "twilio",
    name: "Twilio Programmable Voice + Messaging",
    voiceApi: true,
    smsApi: true,
    aiAutomationAllowed: "with-registration",
    xmr: "no",
    kyc: "email + phone verification; card to upgrade; SMS to US needs A2P 10DLC or toll-free verification",
    monthly: "local number $1.15/mo (first month free after upgrade); free 30-day trial",
    usage: "voice $0.0140/min out, $0.0085/min in; SMS $0.0083/segment + carrier fee ≈ $0.0035–0.005",
    verdict: "PICK for the AI line test: the free trial (75 voice minutes, calls only to verified numbers = your phone) tests voice end-to-end for $0. AI voice calls are allowed with consent (FCC 24-17). SMS to real US phones needs a paid account + toll-free verification (free, days) or 10DLC ($4.50 brand + $15 vetting + $1.50–2/mo).",
    source: "https://www.twilio.com/en-us/voice/pricing/us ; /sms/pricing/us ; https://www.twilio.com/docs/usage/trials (2026-11-29)",
  },
  {
    id: "telnyx",
    name: "Telnyx Voice API + Messaging",
    voiceApi: true,
    smsApi: true,
    aiAutomationAllowed: "with-registration",
    xmr: "no",
    kyc: "KYC at signup possible; business email required; card + verified mobile + service address for Paid; BTC only at Verified tier, $100 minimum",
    monthly: "number $1.00/mo (+$0.10 for SMS)",
    usage: "voice $0.002/min API + $0.005 out / $0.0032 in SIP; SMS $0.004/part + carrier fee",
    verdict: "Cheapest per minute, but harder signup (business email, fraud review). Good production move after the Twilio test; same webhook model.",
    source: "https://telnyx.com/pricing/numbers ; /voice-api ; developers.telnyx.com account-upgrade (2026-11-29)",
  },
  {
    id: "voipms",
    name: "VoIP.ms (SIP + SMS API)",
    voiceApi: true,
    smsApi: true,
    aiAutomationAllowed: "with-registration",
    xmr: "no",
    kyc: "card/PayPal/wire, $15 minimum deposit",
    monthly: "DID $1.10/mo",
    usage: "out $0.01/min, in $0.009/min; SMS $0.0075; API SMS = A2P verification, 100/day default",
    verdict: "SIP route option (needs a SIP UA in the hub — PLANNED). $15 minimum deposit eats the whole test budget.",
    source: "https://wiki.voip.ms/article/Service_Cost (2026-11-11)",
  },
]

export interface AccountStep {
  order: number
  account: string
  needed: "now" | "later" | "optional"
  cost: string
  acceptsXmr: string
  email: string
  envVars: string[]
  steps: string[]
}

export const ACCOUNT_PLAN: AccountStep[] = [
  {
    order: 1,
    account: "New Proton Mail alias for the AI line (e.g. a SimpleLogin/Proton alias)",
    needed: "now",
    cost: "$0 (Proton aliases on your existing plan)",
    acceptsXmr: "n/a",
    email: "one alias, used only for Twilio + ElevenLabs",
    envVars: [],
    steps: ["Create alias in Proton Pass (vault.node01) → note it in the 'Command Hub · Phone' Proton Pass entry."],
  },
  {
    order: 2,
    account: "Twilio (free trial → AI voice line)",
    needed: "now",
    cost: "$0 trial (75 voice min, 100 SMS to verified numbers via Virtual Phone only); upgrade later ≈ $20 first top-up (UNVERIFIED minimum) + $1.15/mo number",
    acceptsXmr: "no (card) — XMR → swap is not offered; pay by card on approval",
    email: "the AI-line alias",
    envVars: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "PUBLIC_BASE_URL", "PHONE_OPERATOR_NUMBERS", "PHONE_OPERATOR_PIN"],
    steps: [
      "Sign up at twilio.com/try-twilio with the alias; verify S3v3n's own mobile (it becomes the verified recipient).",
      "Console → Phone Numbers → copy the trial number (TWILIO_FROM_NUMBER, E.164).",
      "Console → Account info → Account SID + Auth Token → .env.local (chmod 600) and Proton Pass.",
      "Start the webhook gate + tunnel (bash scripts/addins/install.sh phone-line) → PUBLIC_BASE_URL = the https tunnel URL.",
      "Number → Voice 'A call comes in' = POST {PUBLIC_BASE_URL}/api/phone-suite/twilio/voice; Status callback = …/twilio/status; Messaging = …/twilio/sms.",
    ],
  },
  {
    order: 3,
    account: "ElevenLabs (female voice)",
    needed: "now",
    cost: "$0 free tier (10k credits ≈ 20k chars on Flash/Turbo ≈ 15–20 min of speech); Starter $1 first month then $6/mo (30k credits) if more is needed",
    acceptsXmr: "no (card / Apple Pay / Google Pay)",
    email: "the AI-line alias",
    envVars: ["ELEVENLABS_API_KEY", "PHONE_TTS_VOICE_ID", "PHONE_TTS_MODEL"],
    steps: ["Sign up, Profile → API keys → create key (scope: text_to_speech, speech_to_text optional) → .env.local + Proton Pass.", "Pick a premade female voice id (default EXAVITQu4vr4xnSDxMaL 'Sarah'); Voice Library voices are not usable via API on Free."],
  },
  {
    order: 4,
    account: "Monero wallet (Feather or monero-wallet-cli → monero-wallet-rpc on loopback)",
    needed: "later",
    cost: "$0 software; buying XMR: card on-ramps charge ~3–5% + spread and usually KYC; a $15 buy loses ≈ $1–3 to fees",
    acceptsXmr: "it is the XMR wallet",
    email: "none",
    envVars: ["MONERO_WALLET_RPC_URL", "MONERO_WALLET_RPC_USER", "MONERO_WALLET_RPC_PASSWORD", "XMR_SEND_CAP_PER_TX", "XMR_SEND_CAP_DAILY"],
    steps: ["Create wallet on the PC; write the 25-word seed on paper (never in the hub, never in Proton Pass notes synced to cloud unless you accept that).", "Run monero-wallet-rpc bound to 127.0.0.1 with --rpc-login; put the RPC login in .env.local.", "Fund only what an invoice needs (no standing exchange balance)."],
  },
  {
    order: 5,
    account: "Silent.link eSIM",
    needed: "optional",
    cost: "DATA.PLUS $9 one-off (incl. $5 data balance); US.PLUS $98/yr — not needed for the AI phone test",
    acceptsXmr: "yes (also BTC / Lightning / USDT)",
    email: "none (no account; the order page URL is the credential)",
    envVars: ["SILENTLINK_ORDER_TOKEN"],
    steps: ["Order DATA.PLUS with XMR; save the order-page URL in Proton Pass; scan the QR on an eSIM-capable phone; put the token from the URL in SILENTLINK_ORDER_TOKEN for status in the hub."],
  },
  {
    order: 6,
    account: "JMP.chat (your private human number, not the AI)",
    needed: "optional",
    cost: "$4.99/mo, top up in XMR",
    acceptsXmr: "yes",
    email: "an XMPP account (e.g. on a Snikket/Conversations server)",
    envVars: ["JMP_XMPP_JID", "JMP_XMPP_PASSWORD"],
    steps: ["Only for human use under JMP's terms; the hub's JMP SMS client stays available for messages you send yourself."],
  },
]

export const FUNDING_VERDICT = {
  budgetUsd: 15,
  testSpendUsd: "≈ $0 for the first end-to-end voice test (Twilio trial + ElevenLabs free + local Whisper + local brain)",
  isEnough: true,
  detail: [
    "Voice test (AI answers your call, AI calls your phone, memory, tone sensing, female voice): $0 with Twilio trial + ElevenLabs free tier. Twilio's trial prepends a short trial notice to calls.",
    "SMS to your real phone needs a paid Twilio account + toll-free verification (free, takes days) or 10DLC ($4.50 + $15 + $1.50–2/mo ≈ $21 first month) — over $15 with 10DLC; within budget with toll-free after the upgrade top-up (UNVERIFIED minimum).",
    "Silent.link is not required for the AI phone. DATA.PLUS ($9) fits the budget if you want private data on a phone; US.PLUS ($98/yr) does not.",
    "Monero: a $15 card → XMR purchase loses roughly $1–3 to fees and most card on-ramps require KYC. None of the AI-line vendors (Twilio, ElevenLabs) accept XMR or BTC directly at this tier, so XMR only helps for Silent.link / JMP / Mullvad.",
  ],
}

export const ENV_VARS = {
  required_for_voice: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "PUBLIC_BASE_URL", "PHONE_OPERATOR_NUMBERS"],
  voice_quality: ["ELEVENLABS_API_KEY", "PHONE_TTS_VOICE_ID", "PHONE_TTS_MODEL"],
  stt: ["PHONE_STT_URL", "PHONE_STT_TOKEN", "PHONE_STT_FALLBACK"],
  brain: ["PHONE_BRAIN_PROVIDER", "PHONE_BRAIN_MODEL", "PHONE_ASSISTANT_NAME"],
  safety: ["PHONE_OPERATOR_PIN", "PHONE_MAX_CALL_SECONDS", "PHONE_BURST_MAX", "PHONE_SMS_ENABLED", "PHONE_SMS_TRUST_OPERATOR", "PHONE_MAX_OUTBOUND_PER_DAY", "PHONE_SENDER_NAME"],
  storage: ["PHONE_SUITE_DATA_DIR"],
}
