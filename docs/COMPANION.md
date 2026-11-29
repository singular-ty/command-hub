# Companion AI — the hub's local AI twin (`/companion`)

Open **http://127.0.0.1:3100/companion** to land straight in the chat. Model, persona and memory are already filled in.
No token is needed to chat from the same machine (see *Auth* below). Grants, approvals and add-ins need the hub operator
token, pasted once into the *Settings* tab and kept in localStorage `hub-api-token`.

The phone **Device Bridge** family that used to live at `/companion` (landing, `/bridge`, `/hub-view`, `/assistant` with Learn Mode) is now at `/device-bridge-mobile`; the old sub-paths redirect. The phone/voice suite is a
separate build (`/phone-voice`). This build only exposes a control channel for it (see *Phone channel*).

## What it is (and what it is not)

* An ordinary local LLM chat with retrieval and tools, run through the existing **GB-81 Harmonic Resonance gateway**
  (`HarmonicGateway.call`). Each turn is compiled to SIGIL2VEC glyphs. Turns, learned answers and lessons go into a
  **separate spiral memory, encrypted at rest** (AES-256-GCM, `local-data/companion/*.enc`, key `COMPANION_MEMORY_KEY` or
  a generated 600 key file). GB-81 code is consumed as-is, not forked.
* Persona: a holistic, connect-the-dots "zero-point witness" and apprentice developer. It asks questions back, reads
  tone from real signals (text lexicon + negation/intensity/caps/punctuation; with the mic on, WebAudio loudness RMS and
  autocorrelation pitch), and has no built-in knowledge of the operator's name. It learns a name only if you tell it.
* **Sentience:** it never claims to be sentient and never rules out becoming so. The *Growth* tab shows measured counters
  only (turns, learned answers, lessons, curriculum pass rate, memory nodes). These are growth measurements, not
  consciousness scores. Resonance/frequency language is metaphor and never used for auth.
* Retrieval is **lexical BM25** over PII-scrubbed knowledge packs (labelled as such). Glyph embeddings from Σ3D-SYMTRAIN
  are used only through GB-81's compiler. See *SYMTRAIN gate*.

## Models (choice + measured speed)

| Lane | Model | Why | Measured on G18 (RTX 5080) |
|---|---|---|---|
| chat (default) | `huihui_ai/qwen3-abliterated:14b` (9.0 GB Q4) | abliterated (no refusals for defensive/offsec study), fits fully in 16 GB VRAM next to the embedder, strong reasoning; `/no_think` used for chat | MEASURED_CHAT |
| dev (code) | `huihui_ai/qwen2.5-coder-abliterate:14b` (`COMPANION_CODER_MODEL`) | abliterated Qwen2.5-Coder: best local code model that fits the card; used automatically for code/dev-mode turns when installed, otherwise falls back to the chat model | MEASURED_CODER |
| embed | `nomic-embed-text` | already used by the GB-81 gateway | — |

Override per lane: `COMPANION_MODEL`, `COMPANION_CODER_MODEL`, `COMPANION_PROVIDER_<LANE>` / `COMPANION_MODEL_<LANE>`
(e.g. route `dev` to a cloud model through `/api/harmonic`, which keeps the GB-80 ladder, spend gate and MCP default-deny).
Re-measure with `node scripts/companion/bench-models.mjs <model…>` (Ollama's own eval_count/eval_duration).

## Status

| Part | Label | Notes |
|---|---|---|
| Chat at `/companion` (keyboard, Enter sends; mic dictation via browser speech recognition) | RUNNABLE | real local model, no mock replies |
| Encrypted spiral/glyph memory, learned answers, forget | RUNNABLE | |
| Tone estimate (text + voice RMS/pitch) | RUNNABLE | heuristic, shown with its inputs |
| Permission layer (off/ask/auto per capability, audited, revoke-all) | RUNNABLE | default OFF; auto ≤ 4 h and never for destructive caps |
| Tool loop (```companion-action blocks → gate → result → model) | RUNNABLE | max steps bounded |
| Sandbox shell (bash, pwsh, cmd-compat) / code run / labs | RUNNABLE | hardened container `companion-sandbox`; "cmd" is PowerShell with cmd aliases, not cmd.exe |
| Apprentice dev tools (list/read/search/patch/write/delete, test, typecheck, git status/diff/commit on `companion/dev`) | RUNNABLE | operates on a separate clone; **no push** (not available) |
| Web search/read | RUNNABLE | SearXNG (`SEARXNG_URL`) first, DuckDuckGo HTML fallback; SSRF guard |
| Hub twin: pages, modules, health, activity, data read/write/delete (data/ + local-data/ minus secrets), SignalFrame read/post/window control | RUNNABLE | SQLite data editing PLANNED; window control is client-side (BroadcastChannel) |
| Knowledge corpus + scrub + redaction gate | RUNNABLE | see *Corpus* |
| QLoRA dataset | RUNNABLE | `node scripts/companion/build-corpus.mjs --qlora` |
| QLoRA training (`scripts/companion/train_qlora.py`) | PLANNED | needs unsloth/trl in a CUDA venv; refuses unless the redaction gate passed |
| Socratic curriculum | RUNNABLE | results below |
| Pod pool (operator-supplied keys only) | PARTIAL | no pod launched in this build (costs money, needs your approval) |
| Phone channel | PARTIAL | API ready; the phone build has to call it |
| Marketplace add-ins (14 + bundle) | RUNNABLE | Marketplace → "Companion AI twin add-ins"; cross-hub packs via `scripts/companion-addins-pack.mjs` |

## Auth

* **Chat** (`POST /api/companion/ai {action:"message"}` and `GET` status) accepts the hub token, **or** loopback trust:
  Host must be `127.0.0.1[:3100]`/`localhost[:3100]` (the hub port is published on 127.0.0.1 only), there must be no
  cross-site Origin, and `Sec-Fetch-Site` must be same-origin/none. Chat can only *propose* actions. Set
  `COMPANION_LOOPBACK_CHAT=0` to require the token for chat too.
* **Operator** actions (grant, revoke_all, decide, addin, curriculum_run, pod_account_add/remove, forget) always need
  the hub token (`requireHubAuth`, fails closed).

## Capabilities (all default OFF)

`hub.observe`, `data.read`, `data.write`*, `code.read`, `code.write`*, `code.delete`*, `shell`, `code.run`, `web`,
`lab.local`, `lab.pod`, `signalframe.read`, `signalframe.write`. (* = destructive: ask only.)
Always ask, even under auto: `pod.create`, `data.write/delete`, `code.write/patch/commit/delete`.
Every grant, proposal, refusal, approval and execution goes to the `companion-ai` audit stream. This matches the
EchoNexus/MCP **default-deny, scoped, audited** policy.

## Sandbox

`docker compose` service `companion-sandbox` (`deploy/companion-sandbox`): node 22 + python3 + git + ripgrep + pwsh;
user 1000, read-only rootfs, `cap_drop: ALL`, `no-new-privileges`, 3 GB / 512 pids / 4 CPUs, **internal-only network**
(no internet; the hub does web fetches), no docker socket, minimal env (no hub secrets). Mounts: `/work` (labs, volume)
and `/repo` = the companion dev clone (`COMPANION_DEV_REPO`, a separate `git clone` with no push remote, on branch
`companion/dev`). Bearer token: `COMPANION_SANDBOX_TOKEN` in `.env.local` and `SANDBOX_TOKEN` in
`.env.companion-sandbox` (both 600, never committed).
To bring in the companion's work: `git fetch <dev clone> companion/dev` from the main repo, review, merge. The companion
cannot push.

## Corpus, scrub and redaction gate

Packs: `hub` (repo docs, minus excluded personal/evidence files), `squad` (bot purposes), `defense` (offsec/cyber,
**defensive** SS7 and Shadow Brokers study, OSINT), `humanities` (language/logograms/morphemes/etymology, culture,
philosophy, history, psychology, science), `business` (investor/CEO "best for least"), `devplaybook` (repo map,
conventions, design system, how-tos), `curriculum` (lessons learned), `mitre-attack` (enterprise STIX from
github.com/mitre/cti, revoked/deprecated skipped).

Scrubber (`lib/companion-ai/core/scrub.mjs`): a local denylist (`local-data/companion/pii-denylist.json`, 600,
**never committed** so names don't go back into git) with case/separator/possessive variants, plus generic patterns
(emails, phones, private keys, JWTs, prefixed API keys, secret assignments, crypto addresses, home paths, street
addresses). Reports hold category counts and term indexes only, never the identifier. The build **fails closed** without
a denylist. `tests/companion-ai-redaction.test.ts` verifies the real built corpus and **fails the test run** if anything
survives.

CORPUS_RESULTS

## Socratic curriculum

13 graded lessons (L1–L3): hub auth, AXIOS ladder, MITRE technique, SS7 defense, two code puzzles graded by running
tests **in the sandbox**, a hub how-to, honest labels, an ambiguous request (must ask, not guess), a Fourier/spiral
connection, LTV:CAC, and a tool-use lesson. Grading is mechanical (regex rubric / executed tests / question check / tool
proposal). A failed lesson gets one retry with the hint, the lesson is written to `lessons.md` and spiral memory, and if
it stays stuck it files a question for you (*Curriculum* tab).

CURRICULUM_RESULTS

## SYMTRAIN gate

`symtrainGate()` reads GB-81's `latestVerifiedTrainedPack` and only reports trained glyph packs as active when held-out
accuracy ≥ `COMPANION_SYMTRAIN_MIN_ACC` (default 0.95; the first SYMTRAIN run was 787/792 = 99.4 % on unseen fonts).

SYMTRAIN_RESULTS

## Pod pool (off-box compute)

Only keys **you** supply are used: `RUNPOD_API_KEY`, `VAST_API_KEY`, `AKASH_API_KEY` in `.env.local`, or extra accounts
added on the *Settings* tab (stored in `local-data/companion/pod-accounts.json`, 600; keys are never returned by the
API). Offers are sorted cheapest-first across accounts. Every create goes through `lib/pod-providers` `gatedCreate`
(spend gate `free_only` by default, `POD_SPEND_CAP_USD` hard cap, ssh tunnel only, ≤ 4 h then auto-reaped) **and** needs
your approval per action. No accounts are created and no free tiers are farmed. **RunPod has no standing free GPU
tier.** Its credits are paid or promotional. Label: **PARTIAL** until a real pod has been launched and torn down.
Steps: add a key → grant `lab.pod` (ask) → ask the companion for a pod → approve on the Approvals tab → it reports the
tunnel → it tears down at expiry, or ask it to destroy.

## Phone channel (for the phone build)

`POST /api/companion/ai/channel`, header `x-webhook-secret: $COMPANION_CHANNEL_TOKEN` (or `?token=`; ≥ 16 chars),
body `{channel:"sms"|"call", from, text}` → `{ok, reply, pending:[{id,tool}]}`. Same brain and memory.
Approve by text: `APPROVE act_xxxx <PIN>` / `DENY act_xxxx <PIN>` (`COMPANION_PHONE_PIN`). Grants can never change by
phone. The telephony stays in the phone build.

## EchoNexus Prime 42 alignment

* Heimdall routing → lanes `companion:<lane>` through `/api/harmonic` (HarmonicGateway), per-lane model/provider
  overrides. Nothing here duplicates the GB-80 ladder or the GB-88 merge.
* SIGIL2VEC + SYMTRAIN → consumed from GB-81 (compiler, spiral memory, trained-pack gate).
* MCP / GhostRelay default-deny works as two gates, and both must pass. The companion grant (default OFF, per capability) comes first. Then comes the
  EchoNexus policy: `lib/companion-ai/bridges.ts` calls `checkBridge()` in-process for every tool mapped to a bridge in
  `config/echonexus/MCP_POLICY.yaml`. A `denied` verdict refuses the action. `approval_required` forces a pending action even under an auto grant,
  and the operator's approve/deny resolves the single-use EchoNexus approval, which is bound to subject `companion` and the args. Every decision is
  written to the EchoNexus hash-chained audit. Not mapped: the sandbox shell, code.run and lab.*. They run in the isolated sandbox container, and the
  policy's `system.arbitrary_execution: denied` applies to host execution, which the sandbox isn't. (The phone suite does not call `checkBridge()`.)
* GhostRoot knowledge that outlives models → the scrubbed corpus and encrypted memory live in `local-data/companion`
  and stay put when the model changes.

## Models registry + MCP bridges (Ops → models / bridges)

* `GET /api/companion/ai?models=1` returns the registry: `config/companion/MODEL_CATALOG.json` (Nova's 2026-11-29 picks from
  `MODEL_REGISTRY.yaml` plus the GPT t1350u historical roster, regenerated by `scripts/companion/gen-model-catalog.py`) merged live with
  the EchoNexus `config/echonexus/MODEL_REGISTRY.yaml`. "Installed" comes from EchoNexus `GET /api/models` when that route exists, otherwise
  Ollama `/api/tags`. A model that isn't pulled shows its exact `ollama pull …`. Abliterated or uncensored variants sort first, and base models are kept
  as quality controls. Non-Ollama roster items (Whisper, Bark, Tortoise, MiniCPM-o, Stable Diffusion) are labelled external/PLANNED.
* Thinking: `think` is sent only to models whose Ollama `/api/show` lists `thinking`. When /api/show can't be read, the catalog flag is used. When the model is unknown,
  `think` is omitted. mistral-small3.2 has no thinking capability (that was the source of the HTTP 400). `COMPANION_THINK=1` sends `think:true`; the default is false.
* Context: every companion turn sends `num_ctx` = `COMPANION_NUM_CTX` (default 8192). Ollama's 4k default breaks tool calls.
* Hermes Agent (Nous Research): probed at `COMPANION_HERMES_URL` (default: Ollama host on :8642/v1, the Hermes API-server port). When reachable, it
  appears in the picker as an OpenAI-compatible backend (non-streaming). Its tool use is labelled PARTIAL because it has been answering without running tools.
* `GET /api/companion/ai?bridges=1` lists every bridge in MCP_POLICY with the companion tools that reach it:
  RUNNABLE (web, git, sigil2vec, model, filesystem), PARTIAL (vault: needs `GHOSTLIGHT_VAULT_TOKEN` for archive hits;
  runpod: needs operator pod keys; system: status only, host execution denied).

## Environment (all optional; `.env.local`, 600)

`COMPANION_MODEL`, `COMPANION_CODER_MODEL`, `COMPANION_MEMORY_KEY`, `COMPANION_SANDBOX_URL`
(default `http://companion-sandbox:7811`), `COMPANION_SANDBOX_TOKEN`, `COMPANION_CHANNEL_TOKEN`, `COMPANION_PHONE_PIN`,
`SEARXNG_URL`, `COMPANION_LOOPBACK_CHAT`, `COMPANION_SYMTRAIN_MIN_ACC`, `COMPANION_PII_DENYLIST`, `RUNPOD_API_KEY`,
`VAST_API_KEY`, `AKASH_API_KEY`, `POD_SPEND_CAP_USD`. Compose: `COMPANION_DEV_REPO` (host path of the dev clone).
