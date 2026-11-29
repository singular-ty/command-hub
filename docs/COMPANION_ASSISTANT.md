# Companion Assistant

Phase 1 of the hub's personal AI helper. Talk to the hub by chat, command console, or browser voice. It explains hub modules from the hub's own docs, runs commands through NEX, and — only if you opt in — learns your usage rhythm on this box.

**Designed by:** Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Private hub only.

- Page: `/device-bridge-mobile/assistant` (moved from `/companion/assistant`; `/companion` is now the Companion AI chat).
- API: `GET|POST /api/device-bridge-mobile/assistant` — every method requires hub auth (`requireHubAuth`, `requireInSecureMode: true`, fails closed with no token).
- Code: `lib/companion-assistant/{knowledge,consent,predict,router,assistant}.ts`, `components/companion-assistant/AssistantConsole.tsx`.

## Maturity (2026-11-15)

| Part | Stage | Evidence |
| --- | --- | --- |
| Module explanations from hub docs/registry | TESTED | `tests/companion-assistant-knowledge.test.ts`; live: `what is SignalFrame?` answered from `project_registry.json` + `docs/SIGNALFRAME_CONSOLE.md` |
| Intent routing (explain / command / learn / predict / chat) | TESTED | `tests/companion-assistant-router.test.ts` |
| Commands through NEX + Commander token for destructive | TESTED | `tests/companion-assistant-nex-gate.test.ts`, `tests/companion-assistant-route.test.ts`; live `/health` probed 5 services, `/purge` denied |
| Chat through NEX | BUILT, live-checked | Live turn answered by local Ollama via NEX routing; quality depends on which local model NEX picks |
| Learn Mode consent + local profile | TESTED | `tests/companion-assistant-consent.test.ts` |
| Prediction engine (Fourier + sequence model) | TESTED (math) | `tests/companion-assistant-predict.test.ts`; live 12-event run computed order-2 next-request p=1.0, measured top-1 81.8% vs 27.3% baseline |
| Browser voice (mic in, spoken replies out) | BUILT | Uses `lib/voice/useSpeechRecognition` (Voice Bus Phase 3 hook) + `speechSynthesis`. Not automatable in headless CI |
| Twilio text / phone line | DESIGNED | Phase 2 below |
| Voice clone / voice changer | DESIGNED | Phase 3 below |
| Phone guard | DESIGNED | Phase 4 below |

## How it works

### Explaining modules — no invented descriptions

`knowledge.ts` indexes, at request time, only files in this repo:

1. `modules/<id>/module.json` descriptions
2. `public/registry/modules.json` (signed marketplace index)
3. the route table in `docs/MODULE_STATUS.md` (audited status + what's needed)
4. `docs/progress/registry/project_registry.json` (maturity + claim status)
5. the first descriptive paragraph of each `docs/*.md`

An answer is the verbatim source text plus the source path. If nothing matches, the assistant says it won't describe the module without a source. No model writes module descriptions.

### Commands — through NEX

Console verbs map to NEX tools (`lib/nex/tools.ts`):

| Verb | NEX tool | Gate |
| --- | --- | --- |
| `health`, `heimdall`, `status` | `heimdall_health` | read |
| `fabric`, `nodes`, `snapshot`, `compute` | `fabric_snapshot` | read |
| `adapters`, `providers`, `relay` | `list_adapters` | read |
| `vault <query>`, `search <query>` | `vault_search` | read |
| `purge` | `purge_context` | destructive — Commander token |
| `restart <service>` | `heimdall_approve_restart` | destructive — Commander token |

Unknown verbs go to the NEX gate unchanged: unregistered tools are denied, and anything that looks destructive (`delete`, `reset`, `kill`, `overwrite`, `purge`, `restart` …) needs a verified Commander token bound to that exact action with target `autonomy` (`lib/security/commander-token.ts`). Tokens are single-use. A client-side "approved" flag is never accepted. The page has a Commander token field that is not stored.

In a chat box, a plain sentence never becomes a command — commands need `/verb`, `run verb`, or `nex verb`. On the Console tab, plain lines are commands unless they are questions.

### Learn Mode — opt-in, local, deletable

- **Default OFF.** Mic, spoken replies and Learn Mode all start off. Nothing is written for a user until they consent.
- Consent needs a literal `true` (`/learn on` or the checkbox). Voice turns need a second switch (`/learn voice on`). Message text is stored only with a third switch (`/learn text on`); otherwise only time, channel, intent and a request key are kept.
- Storage: `local-data/companion-assistant/users/<sha256(user)[0:16]>/` (`consent.json`, `activity.jsonl`; mode 0600/0700). Override with `COMPANION_ASSISTANT_DATA_DIR`. `local-data/` is git-ignored.
- `/forget` or **Forget me** deletes that directory. Turning Learn Mode off stops capture immediately.
- A corrupt consent file is treated as no consent.

### Prediction engine — measured numbers only

`predict.ts` is pure math over the user's own stored events:

- **Rhythm (Fourier):** hourly counts between first and last event, trimmed to whole days, mean removed, DFT power spectrum. Reports the top 3 periods, the share of power in the 24 h-periodic component (fundamental plus exact harmonics), and the weekly share when there are 2+ weeks of data. Needs ≥ 20 events over ≥ 48 h.
- **Daily profile:** a 24-bin local-hour histogram, plus the peak hour from the phase of the 24 h harmonic, and the next likely active hour from a 3-harmonic reconstruction. Needs ≥ 10 events. Uses the browser's `getTimezoneOffset()`.
- **Next request:** a variable-order Markov model (order 2 → 1 → 0 backoff) over request keys, giving top-3 next requests with probability and count. Accuracy is measured by online evaluation (predict step i from steps 0..i−1) and shown next to a most-frequent baseline. Needs ≥ 10 requests.

Below a threshold, the API returns `status: "insufficient_data"` with what it has and what it needs, and the UI shows that instead of a number.

## API

```
GET  /api/device-bridge-mobile/assistant                      → knowledge counts, consent, storage summary
POST { action: "message", text, channel?, commanderToken?, privacy?, tzOffsetMinutes? }
POST { action: "consent", learn?, voice?, storeText? }
POST { action: "predict", tzOffsetMinutes? }
POST { action: "explain", query }
POST { action: "forget" }
Headers: Authorization: Bearer <HUB_API_TOKEN>, optional x-companion-user: <name>
```

## What is not tested yet, why, and what testing requires

1. **Browser voice end-to-end.** Chrome's SpeechRecognition needs a real microphone and Google's speech service, and neither exists in headless CI. To test: open `/device-bridge-mobile/assistant` in Chrome on a machine with a mic, press **Mic off** to start listening, speak "what is compute", and confirm the transcript is sent as a `voice` turn and is **not** recorded unless voice consent is on.
2. **Prediction quality on real behavior.** The math is unit-tested on constructed signals with known answers. Whether predictions are useful depends on weeks of your real usage. To validate: turn Learn Mode on for 2–3 weeks, then check `/predict` top-1 accuracy against the baseline it reports.
3. **Chat answer quality.** NEX picks the local model through GhostRelay. On this box the live check was answered by `moondream2` (a small vision model), because only `moondream2`, `qwen2.5:0.5b` and `nomic-embed-text` are installed. To improve: install a stronger local text model (e.g. Mistral 7B / Llama 3.1 8B) or configure a remote route with `privacy=remote-ok`.
4. **Destructive commands that actually execute.** `purge_context` and `heimdall_approve_restart` have no NEX handler yet, so even with a valid Commander token NEX reports "no handler". Nothing is faked. To test real execution: implement the handlers in `lib/nex/tools.ts` with audit logging, then mint a token with `COMMANDER_TOKEN_SECRET` set.
5. **Multi-user identity.** The user id comes from the `x-companion-user` header behind the single hub token. That separates profiles but is not authentication per person. Real per-user auth needs per-user hub accounts or tokens.

---

## Later phases (DESIGNED — not built)

These are designed and ordered. None of them are implemented in Phase 1.

### Phase 2 — Twilio text + dedicated phone line (DESIGNED)

- SMS and voice to a dedicated Twilio number. Inbound webhooks → companion turn → reply by SMS or TTS. Reuses the existing `lib/caller` Twilio path (the AI Caller has no demo mode; it returns 503 when unconfigured).
- Needs: a Twilio account plus a number (about $1–2/month plus usage), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `PUBLIC_BASE_URL` reachable by Twilio, and webhook signature verification.
- Learn Mode consent applies to SMS and calls the same way (off by default).
- Test plan: Twilio test credentials for signature/route tests, then one live SMS round trip.

### Phase 3 — voice clone / live voice changer (DESIGNED)

- Live pitch and formant modulation on calls the hub carries (Web Audio / WebRTC pipeline), and cloning **your own** voice from your own consented samples. No cloning of other people's voices.
- Routing limit: the hub can only process calls that pass through it — calls placed from the Twilio number, or calls forwarded to it. It cannot touch ordinary carrier calls on a stock phone line.
- Call recording: two-party-consent states (e.g. CA, FL, PA) require telling the other party. Build in an announcement option and default it on.
- Test plan: offline audio fixtures for the DSP chain (measured pitch shift in cents), then a live Twilio call.

### Phase 4 — phone guard (DESIGNED)

- A Heimdall agent on the phone (Termux or the companion app) watches installed apps, permission changes, network connections, and SIM/carrier info, then reports to Heimdall health and alerts on changes.
- On a stock phone, reading the SIM card's internal code or flashing the SIM is not possible. That needs a SIM card reader or root.

### HeimdallOS / custom GrapheneOS (DESIGNED — unlocks Phases 3–4)

The planned custom GrapheneOS build (HeimdallOS) would bake the companion and Heimdall agent into the OS. With system-level access it would unlock what a stock phone blocks:

- **SIM-level access:** reading SIM/eSIM data from the OS layer, for phone-guard integrity checks.
- **SIP trunking / call interception on the device:** carrying the phone's own calls over a SIP trunk the hub controls, so the voice changer and recording can work on the phone's calls, not just Twilio-routed ones.
- **Privileged telemetry:** an app/permission/network monitor without Termux limits.

Status: DESIGNED. Requires the custom OS build, signing keys, a supported Pixel, and a SIP provider. All of this stays private. Recording-consent law still applies to calls carried this way.
