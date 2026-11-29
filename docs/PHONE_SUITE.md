# Phone · Voice Suite

Built on the G18 for S3v3n, 2026-11-29 (t1319u–t1329u). UI: `/phone-voice`. API: `/api/phone-suite` (hub token) plus Twilio webhooks under `/api/phone-suite/twilio/*`, which are checked with the X-Twilio-Signature header. Code: `lib/phone-suite/*`. It ships as five marketplace add-ins (`modules/<id>/module.json`), and each add-in has a one-command installer at `bash scripts/addins/install.sh <id>`.

Research date: 2026-11-29. Prices change often. Every figure has a source in `lib/phone-suite/plan.ts`. Anything not checked on an official page is marked UNVERIFIED.

## 1. What talks to what

```
caller ⇄ PSTN ⇄ Twilio number ──webhook (signed)──► cloudflared ► webhook_gate.py (127.0.0.1:9311, phone paths only) ► hub :3100
                                                                                                          │
   <Record> turn (≤20 s) ◄── TwiML ◄── reply ◄── ElevenLabs TTS (female, tone-tuned) ◄── brain (Harmonic gateway, local abliterated model)
        │                                                                                    ▲
        └── recording (WAV 8 kHz) ─► prosody engine (pitch/energy/spread/rate → z vs caller baseline)
                                   └► faster-whisper sidecar on the 5080 (172.18.0.1:9310, bearer token) ─► text ─┘
```

- **Memory.** Every caller has a record in `local-data/phone-suite/callers.json` (chmod 600): turns, a prosody baseline, and a remember-consent flag. A stranger's words are kept only if they answer yes to "May I remember this conversation?". The operator's verified calls also go into Harmonic spiral memory (`remember:true`), the same brain the companion uses.
- **Tone and emotion.** These are computed prosody states: calm, neutral, activated, agitated, plus a "tone shift" flag. They come from measured pitch, energy, pitch spread and onset rate, compared against that caller's own baseline. They are not felt emotion and not stress or lie detection.
- **Voice getting better over time.** A UCB1 bandit chooses among four ElevenLabs voice presets for each tone state. It learns from two signals: the caller's next measured arousal (calming an agitated caller earns a reward) and your 1–5 star ratings. The rewards are logged in `voice-tuning.json` and shown on the page.
- **Recordings.** The hub downloads each turn's recording, transcribes it, and then deletes it at Twilio. Only the text is kept, and only under the consent rules above.

## 2. Status

| Part | Status | Evidence |
|---|---|---|
| Prosody engine (WAV/µ-law decode, F0, energy, baseline, labels) | TESTED | `tests/phone-suite.test.ts`: F0 within 3 % on synthesized tones, silence/baseline/activated cases |
| Voice-tuning bandit + operator ratings | TESTED | same |
| Caller memory and remember consent | TESTED | same |
| Call turn pipeline (recording → prosody → STT → brain → TTS → TwiML) | TESTED with injected edges | same: operator call end to end; STT-down gives an honest failure message |
| Twilio signature on webhooks (reuses `lib/caller`) | TESTED | valid passes, tampered fails, missing PUBLIC_BASE_URL fails |
| Consent / TCPA / DNC / confirm-token gate on outbound | TESTED | reuses `lib/phone-privacy` + `lib/caller` |
| SMS sensitive-content guard | TESTED | codes, cards, SSNs, keys, XMR/BTC addresses refused |
| Telecom defense detectors (spoof gate, OTP, region drift, burst, PIN) | TESTED | same |
| Checkout planner (XMR direct → swap → card) | TESTED | same |
| Add-in manifests (plugin SDK validation) | TESTED | same |
| faster-whisper sidecar on the 5080 | see BUILD_LOG | `scripts/addins/install.sh voice-pipeline`, then `scripts/addins/stt-sidecar.sh` |
| ElevenLabs TTS | PLANNED until `ELEVENLABS_API_KEY` is set | without a key, calls use Twilio's Polly voice and say so in the log |
| Live phone call | PLANNED until Twilio keys + PUBLIC_BASE_URL are set | — |
| SMS to real US phones | PLANNED | needs a paid Twilio account + toll-free verification (or 10DLC), then `PHONE_SMS_ENABLED=1` |
| SIP route (JMP/VoIP.ms via a SIP user agent, SIP-TLS + SRTP) | PLANNED | not built |
| Marketplace signed-index entries | PARTIAL | `public/registry/phone-suite-addins.json` is waiting for a signature (the signing key is not on this machine). Add-ins are disk-scanned meanwhile |

## 3. Providers: why Twilio for the AI line

| Provider | Call/SMS API | AI automation allowed | XMR | Cost |
|---|---|---|---|---|
| Silent.link | **No.** Status/top-up API only. No outbound SMS, no voice | n/a | yes | DATA.PLUS $9 one-off; US.PLUS $98/yr, inbound SMS $0.045 |
| JMP.chat | SMS over XMPP, SIP voice | **No.** The FAQ forbids "automations, marketing, or campaigns" | yes | $4.99/mo |
| **Twilio** | Voice + SMS REST/webhooks | yes, with consent; SMS needs toll-free verification or 10DLC registration | no | trial free; $1.15/mo number; $0.014 out / $0.0085 in per min |
| Telnyx | Voice + SMS | same as Twilio | BTC only at the Verified tier, $100 minimum | $1/mo; ~$0.007/min all-in |
| VoIP.ms | SIP + SMS API | A2P verification | no | $1.10/mo DID; $15 minimum deposit |

## 4. Account and funding plan (the $15 test)

Signup order: (1) a Proton alias for the AI line, (2) Twilio trial, (3) ElevenLabs free tier, then optionally (4) the Monero wallet, (5) Silent.link, (6) JMP for your own human use.

- **Test cost: about $0.** The Twilio trial includes 75 voice minutes, but it can only call verified numbers, meaning your phone. Trial calls start with a short Twilio trial notice. ElevenLabs free gives 10k credits, about 20k characters on Flash. Whisper and the brain run locally.
- **$15 covers** the voice test (free), plus Silent.link DATA.PLUS ($9) if you want private phone data.
- **$15 does not cover** US.PLUS ($98/yr) or 10DLC SMS registration (about $21 for the first month).
- **Monero.** A $15 card purchase loses about $1–3 to fees, and most on-ramps require KYC. Twilio and ElevenLabs don't take crypto, so XMR is only useful here for Silent.link, JMP and Mullvad.

Env vars go in `.env.local` (chmod 600, never in git):

| Group | Vars |
|---|---|
| Voice line | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `PUBLIC_BASE_URL`, `PHONE_OPERATOR_NUMBERS`, `PHONE_OPERATOR_PIN` |
| Voice | `ELEVENLABS_API_KEY`, `PHONE_TTS_VOICE_ID`, `PHONE_TTS_MODEL` |
| STT | `PHONE_STT_URL`, `PHONE_STT_TOKEN` (both written by `stt-sidecar.sh`), `PHONE_STT_FALLBACK` |
| Brain | `PHONE_BRAIN_PROVIDER`, `PHONE_BRAIN_MODEL`, `PHONE_ASSISTANT_NAME` |
| Safety | `PHONE_MAX_CALL_SECONDS`, `PHONE_BURST_MAX`, `PHONE_SMS_ENABLED`, `PHONE_SMS_TRUST_OPERATOR`, `PHONE_MAX_OUTBOUND_PER_DAY`, `PHONE_SENDER_NAME` |
| Wallet / eSIM | `MONERO_WALLET_RPC_URL`, `MONERO_WALLET_RPC_USER`, `MONERO_WALLET_RPC_PASSWORD`, `XMR_SEND_CAP_PER_TX`, `XMR_SEND_CAP_DAILY`, `SILENTLINK_ORDER_TOKEN` |

## 5. Bring-up (after the accounts exist)

1. `bash scripts/addins/install.sh voice-pipeline`, then `bash scripts/addins/stt-sidecar.sh`
2. `bash scripts/addins/phone-line.sh --tunnel`. Copy the printed `PUBLIC_BASE_URL` into `.env.local`.
3. Put the Twilio SID, auth token and number, your number in `PHONE_OPERATOR_NUMBERS`, a 4–8 digit `PHONE_OPERATOR_PIN` and `ELEVENLABS_API_KEY` into `.env.local`.
4. Restart the hub container. In the Twilio console, set the number's Voice webhook to POST `…/api/phone-suite/twilio/voice` and the status callback to `…/twilio/status`.
5. Test inbound: call the Twilio number from your phone. A caller ID with STIR/SHAKEN "A" attestation, or the PIN, makes you the operator.
6. Test outbound: on `/phone-voice`, Record consent (your number + timezone), then Prepare AI call, then Confirm within 2 minutes.

## 6. Hardening and the defensive telecom threat model

The full study notes are in `lib/phone-suite/telecom-defense.ts` (`THREAT_MODEL`) and on the page. In short:

- **SS7 / Diameter** (location tracking, SMS interception, call forwarding, IMSI catchers) targets SIMs and eSIMs. The AI line is VoIP with no SIM. The hub never sends sensitive data over SMS and alerts on one-time codes nobody requested. Use passkeys, TOTP or hardware keys instead of SMS 2FA. Turn off 2G on the handset.
- **Caller-ID spoofing** is the practical attack on an AI line. Operator privileges require STIR/SHAKEN A attestation or the PIN. Anything else counts as a stranger and raises a spoof-suspect alert.
- **SIP.** No public SIP listener runs. If a SIP route is added later, it must use SIP-TLS on 5061 with SRTP only, never UDP 5060, plus provider IP ACLs and spend caps.
- **Exposure.** The tunnel reaches only `webhook_gate.py`, which forwards only the four webhook paths and the audio clip path. Everything else gets a 404 and never reaches the hub. The gate re-encodes Twilio's form body as JSON `{"params":{…}}`, so the pinned CSRF gate (`lib/security/csrf.ts`, in the integrity baseline) is left unchanged. The routes still verify the signature over those params (`readTwilioWebhook`, a guard the route-auth inventory recognises). Audio clip URLs are capabilities: `?exp=&sig=` HMAC-SHA256 over a random per-install key (`local-data/phone-suite/audio.key`, chmod 600), 10-minute expiry. The gate only forwards a GET that matches that exact shape.
- **Shadow Brokers dumps** were firewall and Windows/SMB tooling. No SS7 toolset in them is publicly confirmed (UNVERIFIED). The relevant defense is to keep hosts patched, keep SMBv1 off and keep RDP/SMB off the internet.
- Nothing in this suite sends SS7, Diameter or GTP traffic, and nothing implements an attack.

## 7. eSIM verdict

An eSIM can't be virtualized. Profiles live in a physical eUICC (GSMA SGP.22), so no emulator or VM can hold the Silent.link eSIM. Two paths do work. One is an eSIM-capable phone (for example a Pixel on GrapheneOS) attached over ADB for status and its SMS inbox. The other is a removable eUICC card (9eSIM / eSIM.me) in an LTE USB modem, loaded with `lpac`, which gives the laptop data only. Silent.link has no voice and no outbound SMS, so the AI voice line stays on Twilio or Telnyx.

## 8. Pay-vendor rule (t1318u)

`planCheckout(vendor, usd)`: if the vendor takes XMR, pay from the hub wallet with human-approved, capped sends. If it takes BTC, LTC or USDC, do a fixed-output XMR swap for exactly the invoice, sent to the vendor's address (never to an exchange account). If it is card-only, pay by card only through an approved order card. No exchange balance is ever left standing.
