# EchoNexus Prime 42 — merged into Command Hub

Source: GPT-recovered master architecture pasted by S3v3n on 2026-11-29 (t1350u), "merge it all with what we already have" (t1351u).
USER-ORIGINATED design (Christian Wilford / s3v3n). Merged and implemented with Grok Bot, 2026-11-29.
UI: `/echonexus` · API: `/api/echonexus` · config: `config/echonexus/*.yaml` · code: `lib/echonexus/*`.

Rule for this merge: extend what already runs, never fork it. Status labels: **RUNNABLE / PARTIAL / UI-ONLY / MISSING / PLANNED**.
Similarity (cosine, resonance, interference) is retrieval, not meaning or truth. Frequency/resonance words are labels, not auth.

## Locked naming (unchanged)

EchoNexus = umbrella platform · NEX = day-to-day local assistant · Heimdall = watchdog/router/API bridge · GhostRelay = provider/model relay ·
SignalFrame = message/event schema + workspace · WhisperMesh = voice/audio/comms/event bus + inter-AI envelope · MirrorNet = memory/reflection/offline knowledge ·
VaultSync / Ghostlight Vault = memory · Pulsar = scheduler (`docs/PULSAR.md`, RUNNABLE as of 2026-12-11 — not a 13th layer; listed under layer 01) · AXIOS = evidence/analysis agent (not the whole stack) · ΣC²-L = constraint/drift · Command Hub = operator UI.

## Gap map (12 layers → hub)

| # | Layer | Before merge (2026-11-29 AM) | After merge | Where |
|---|---|---|---|---|
| 01 | EchoNexus Prime 42 — orchestration | PARTIAL (brain hemispheres, constellations, NEX, no umbrella view) | RUNNABLE | `lib/echonexus/layers.ts`, `chain.ts`, `/echonexus` |
| 02 | BlackFrame — infra/OS | PARTIAL (Docker on G18, Tauri shell) | PARTIAL (+ NODE_REGISTRY; multi-node PLANNED) | `docker-compose*.yml`, `src-tauri`, `config/echonexus/NODE_REGISTRY.yaml` |
| 03 | Heimdall — inference gateway | PARTIAL: three routers side by side (GhostRelay, Harmonic gateway, GB-80 ladder on an unmerged branch) | RUNNABLE: one router over all three + pods + registry roles | `lib/echonexus/heimdall.ts`, `lib/ghostrelay`, `lib/harmonic/gateway.ts`, `lib/overflow-ladder` |
| 04 | CommandHub — operator UI | RUNNABLE | RUNNABLE (+ `/echonexus`, module `echonexus-prime42`) | `app/`, `modules/echonexus-prime42/module.json` |
| 05 | SignalFrame / NEX | RUNNABLE (A–G merged; the simulated `lib/signalframe-bridge.ts` is gone) | RUNNABLE | `lib/signalframe`, `hooks/useSignalFrame.ts`, `lib/nex` |
| 06 | WhisperMesh | PARTIAL (SSE/BroadcastChannel/RelayDaemon; no inter-AI envelope) | RUNNABLE envelope + daisy chain; cross-hub mesh PARTIAL | `lib/signalframe/transports`, `lib/echonexus/whispermesh-envelope.ts`, `chain.ts` |
| 07 | SIGIL2VEC | PARTIAL (text index + harmonic glyph compiler; no entity registry) | RUNNABLE (+ glyph entity registry w/ sha256, semver, embedding/geometry refs); image identify PARTIAL (python not in container) | `lib/sigil2vec`, `lib/harmonic/compiler.ts`, `lib/echonexus/sigil-registry.ts`, `lib/glyphsnap` |
| 08 | Σ3D-SYMTRAIN | PARTIAL (lesson bus; real numpy trainer lived only in the dead `singularity-defense` engines org) | PARTIAL: CUDA trainer on the 5080 + pass gate; Omniverse/Isaac PLANNED | engines `symtrain/python/train_cuda.py`, `lib/compute-fabric/trained-packs.ts` |
| 09 | ΣC²-L | RUNNABLE (anti-drift, return-to-self, baseline drift) | RUNNABLE; ΣC³-L / Σ0–VANTAS / DREAMLATTICE PLANNED | `lib/constellation/antidrift.ts`, `lib/harmonic/baseline.ts` |
| 10 | SigPod / RunPod | PARTIAL (SigPod console, pod-providers built to API docs, not live) | PARTIAL (+ worker roles in registry + router lane); no burner accounts by design | `app/sigpod`, `lib/compute-fabric`, `lib/pod-providers`, `MODEL_REGISTRY.yaml` |
| 11 | GhostRoot / VaultSync / MirrorNet | PARTIAL (vault + obsidian + sigil2vec + spiral memory, separate) | RUNNABLE unified read-only search; MirrorNet replication PLANNED | `lib/echonexus/ghostroot.ts` |
| 12 | MCP / GhostRelay bridges | MISSING (hub API auth only; no per-bridge policy) | RUNNABLE default-deny policy + single-use approvals + hash-chained audit; standalone MCP server PLANNED | `config/echonexus/MCP_POLICY.yaml`, `lib/echonexus/bridge-policy.ts` |
| — | Aether-Lite (mobile) | PLANNED | PLANNED (adb Phone Suite/Android Lab RUNNABLE, WRAITH Kotlin bridge PARTIAL) | `lib/phonesuite`, `lib/graphene`, `lib/mobile/graphene-bridge.ts` |

The 12 rows above are the 2026-11-29 merge. Pulsar was only a name then. As of 2026-12-11 it is a RUNNABLE scheduler under layer 01 (`lib/pulsar`, `/api/pulsar`). It is not a new layer. What it does and does not do is in `docs/PULSAR.md`.

## Heimdall router (layer 03)

`planRoute()` / `heimdallCall()` in `lib/echonexus/heimdall.ts`. Order of candidate lanes:

1. **local** — GhostRelay local-first decision (capability, privacy, resources) with the role's preferred model from `MODEL_REGISTRY.yaml` (only if the live Ollama lists it).
2. **pod** — Harmonic `PodRegistry` entries other than local (tunnel rule + spend gate, free_only by default).
3. **ladder** — GB-80 overflow ladder rungs beyond local (runpod-tunnel, runpod-api), spend-gated by `local-data/spend-gate.allow`.
4. **cloud** — Venice / xAI / OpenAI / Gemini / Groq, only with a key present.

`privacy=local-only` (default) or a `private` context tag ⇒ lanes 2-4 are listed with the reason and never used. Execution goes through the Harmonic gateway (glyph compile, spiral memory, anti-drift, return-to-self) for local/pod/cloud and `ladderChat()` for ladder rungs. When all lanes fail: `ok:false` + per-attempt errors, never placeholder text.

GB-80 (`feat/overflow-ladder`, 2157d0a) was not on main; it is merged by this change (only BUILD_LOG conflicted, union-resolved).

## Bridge policy (layer 12) — shared contract for GB-84 companion and GB-86 phone

```ts
import { checkBridge } from "@/lib/echonexus/bridge-policy"
const d = checkBridge("git", "push", { subject: "companion", args: { branch }, approvalId })
// d.verdict: "permitted" → do it · "denied" → don't · "approval_required" → surface d.approvalId to the operator, retry with it after approval
```

- Default deny: unknown bridge or action ⇒ denied; unreadable policy ⇒ everything denied; an unknown verdict string ⇒ denied; only `default_access: permit` (exact) opens the default.
- Approvals are single-use, TTL-bound (900 s), and bound to bridge + action + subject + SHA-256 of the args.
- Operator resolves them in `/echonexus` → Bridges, or `POST /api/echonexus {action:"enx.policy.approve", id}` (operator only).
- Every decision → `local-data/echonexus/bridge-audit.jsonl`, SHA-256 hash chain (`verifyAudit()` detects edits/deletions).
- HTTP callers: `POST /api/echonexus {action, subject:"companion", approvalId?}` — non-operator subjects are policy-gated (202 + approval, 403 deny).
- `runpod.create_account: denied` and `system.arbitrary_execution: denied` are deliberate.

## WhisperMesh envelope + inter-AI chain (layers 05/06)

Envelope = t1350u §11 shape plus `hop`, `payload`, `parent_digest`, `created_at`. `integrity.digest` = SHA-256 of the canonical (sorted-key) JSON of every other field. `verifyChain()` checks each digest and the parent links. Integrity only — not encryption, not auth.

`runChain()` seats: planner (REASON) → reasoner (REASON) → verifier (CODE, told to critique, not agree) → synthesizer (REASON). Each seat is a real Heimdall call. The envelope chain is archived to `local-data/echonexus/chains/<trace>.json` and a one-line note goes to the SignalFrame team bus (`system` channel; skipped for PRIVATE). The chain never runs tools; consequential actions stay with the operator.

## GhostRoot (layer 11)

`ghostrootSearch(q)` fans out to Ghostlight Vault (FTS), Obsidian vault (term frequency), SIGIL2VEC index (cosine), Harmonic spiral memory (resonance + interference) and the sigil registry. Each source reports ok / empty / unavailable and its own score kind; there is no blended "relevance" number. Read-only; writes go through `vault.write = approval_required`.

## Σ3D-SYMTRAIN on the RTX 5080 (layer 08)

- `symtrain/python/train_cuda.py` (singular-ty-engines): same procedural-font glyph data, font-family splits, MLP (1024→256→128 SIGIL2VEC head→C) and pack format as `train_real.py`; the optimisation loop runs on CUDA via PyTorch (`~/unsloth-env`, torch cu128). Best weights are scored with the same numpy evaluation as the CPU trainer, so numbers are comparable.
- Gate: registered into the hub compute-fabric only when held-out test accuracy ≥ 0.95 (and ≥ 3× chance). Failed runs are kept and reported.
- The hub container has no python, so training and identify run host-side on G18; packs are copied into the hub's compute-fabric volume and verified by SHA-256 (`/api/sigpod?action=trained_packs`, `/echonexus` → Registries).
- **Omniverse / Isaac Sim: PLANNED.** Not installed; Isaac Sim needs a supported RTX workstation install with its own driver/runtime stack and is not something this change can install headlessly in WSL on a laptop. The adapter keeps reporting `unavailable`.
- The data is synthetic (fonts), labelled as such. A glyph classifier is not evidence that symbols compress meaning — that hypothesis still needs the baseline comparisons described in t1350u §06.

## Model population (MODEL_REGISTRY.yaml)

Current G18 roster (abliterated defaults): `huihui_ai/qwen3-abliterated:14b` (default), `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M`, `huihui_ai/mistral-small-abliterated:24b`, vision `mistral-small3.2:24b` / `qwen3.8:27b`, embeddings `nomic-embed-text`. Presence is probed live; the file never claims a model is installed. The 20-family historical roster from 2025 (LLaMA 2 … Stable Diffusion) is kept as reference only. No local Stable Diffusion runtime ⇒ IMAGE role PLANNED; AUDIO is served by the voice/phone stack ⇒ EXTERNAL.

The single catalog is `lib/models/registry.json`. Heimdall reads that file. This YAML is only the routing view. `qwen3.8:27b` is a real Ollama tag (18 GB, Q4_K_M, 256K, thinking/tools/vision) and does not fit in 16 GB VRAM (`offload`). See Model registry below.

Runtimes: Ollama RUNNABLE. LM Studio / llama.cpp / LocalAI / vLLM PLANNED (GhostRelay's openai-compatible adapter can reach one once an endpoint is configured). Frameworks from t1350u §03 (ExLlama, KoboldCpp, CrewAI, AutoGen, …) are not installed and not claimed.

## Nodes (NODE_REGISTRY.yaml)

Active: **G18 Strix (RTX 5080 16 GB, 32 GB RAM)** + on-demand SigPod mesh (operator keys only). Retired and documented: EchoNexus_Prime_42 tower (4070), P16 Maverick, Heimdallr P14s, GhostRoot T7, EchoComm Pi. Planned: Pixel/GrapheneOS field node.

## Aether-Lite / mobile — PLANNED

| Aether-Lite part | Reality today |
|---|---|
| Sentinel (status/diagnostics) | Phone Suite over adb (files, logcat, install, forward) — RUNNABLE from the hub, not on-device |
| Dialog | Phone line / voice suite (GB-86, in progress) |
| Agent | none on-device — PLANNED |
| Ghost (private local workflows) | Termux kit in singular-ty-engines `termux_engine` — PARTIAL, not wired to the hub |
| GhostRelay (node access) | hub API over tunnel only — PLANNED for a phone client |
| SRCpy-Link | adb tooling in `lib/graphene` — PARTIAL |
| WhisperMesh client | envelope spec exists (`lib/echonexus/whispermesh-envelope.ts`); no phone client — PLANNED |

## Add-ins

Five built-in add-ins with one-click install (`/echonexus` → Add-ins): `enx-heimdall`, `enx-bridges`, `enx-ghostroot`, `enx-sigils` (needs bridges), `enx-chain` (needs heimdall). Disabled add-ins make their API actions return `403 addin_disabled`. State: `local-data/echonexus/addins.json` (mode 600).

## Pulsar (scheduler)

RUNNABLE single-process scheduler. Code: `lib/pulsar`. API: `/api/pulsar`. State: `local-data/pulsar/state.json`. Contract and limits: `docs/PULSAR.md`.

It registers cron, interval, and one-shot schedules, coalesces missed instants to the latest due one, refuses a second in-flight dispatch for the same schedule, and enqueues work with `submitFabricJob`. Any scheduled action that crosses a bridge calls `checkBridge` (default deny) before that enqueue. It does not execute model calls, mark fabric jobs complete, or run on more than one node.

## Still PLANNED (honest list)

Omniverse/Isaac Sim 3D training environment · ΣC³-L / Σ0–VANTAS / DREAMLATTICE · MirrorNet multi-node replication · standalone MCP server exposing the bridges · LM Studio / llama.cpp / vLLM / LocalAI runtimes · local Stable Diffusion · Aether-Lite client · multi-node BlackFrame · Pulsar multi-node scheduling and a calendar UI (the single-process scheduler is RUNNABLE; see `docs/PULSAR.md`).


## Model registry

Single source of truth: `lib/models/registry.json`, loaded by `lib/models/registry.ts` (`loadRegistry`, `getInstalledStatus`). `GET /api/models` merges each entry with a live `GET {OLLAMA_HOST}/api/tags` probe. If Ollama is unreachable, `installed` is `unknown` and the error is returned. A model is `installed` only when the tag matches, including a trailing `:latest`. `config/echonexus/MODEL_REGISTRY.yaml` is the routing view Heimdall already used. Heimdall reads the JSON, so editing the YAML does not change routing.

VRAM classes are **estimates** from the published file size against an RTX 5080 laptop (16 GB VRAM, 32 GB RAM) (`fitBasis: "estimated"`). Rough bands: ≤12 GB `fits`, 13–15 GB `tight`, 16–32 GB `offload`, above that `no`. `gpt-oss-abliterated:20b` is 14 GB and is marked `fits` only with context held to about 8–16K. Sizes and badges were read from ollama.com library pages on 2026-11-29. A null tag means the page was missing or the tag was not verified. No tag or size was invented.

Five entries carry a `measured` block from NEX on the G18 (Ollama 0.40.19, RTX 5080 16 GB, 256 output tokens, ctx 4096, think off, mean of 3 runs, 2026-11-29 11:10–11:14 AM PT). Evidence label `OBSERVED@G18`. No other entry has a measured block.

| Tag | GPU | tok/s | TTFT | Notes |
|---|---:|---:|---:|---|
| `huihui_ai/qwen3-abliterated:14b` | 100% | 61.4 | 26 ms | One run stalled at 20 s |
| `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` | 76% | 90.1 | 23 ms | Fastest measured model mostly on the GPU. NEX's pick for chat and coder |
| `huihui_ai/mistral-small-abliterated:24b` | 95% | 31.8 | 41 ms | Think on returns HTTP 400. Hermes: `/reasoning none` |
| `mistral-small3.2:24b` | 87% | 21.0 | 60 ms | Think on returns HTTP 400. Hermes: `/reasoning none` |
| `qwen3.8:27b` | 76% | — | — | Installed on the G18. Not benched |

`supportsThinking` is true only when the library page shows a `thinking` badge. Both Mistral tags above have **no** thinking badge and return HTTP 400 with think on, so `supportsThinking` is false. Hermes must use `/reasoning none` for them. `mistral-small3.2:24b` is vision+tools, 15 GB, Q4_K_M, `vramFit` tight.

### Recommendation (24–32B)

No verified dense 24–32B Q4 abliterated tag fits in 16 GB with useful context.

- Quality pick, partial offload: `ollama pull huihui_ai/Qwen3.8-abliterated:27b` (18 GB, Q4_K_M, 256K, thinking+tools+vision). `recommended: true`.
- Same model, all-in-VRAM, small context: `ollama pull huihui_ai/Qwen3.8-abliterated:27b-q3_K` (14 GB, Q3_K_M, borderline, about 4–8K estimated).
- Best fully-in-VRAM reasoning model (20B, not 24–32B): `ollama pull huihui_ai/gpt-oss-abliterated:20b` (14 GB, 128K, thinking+tools). The tag card prints quantization **F16**, not mxfp4. Sibling `:20b-mxfp4` is also listed at 14 GB.
- Measured speed, not a replacement for the quality pick: `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` was the fastest G18 run that stayed mostly on the GPU (90.1 tok/s, 76% GPU, 23 ms TTFT). NEX's pick for chat and coder.

Hermes doc suggestion only (thinking+tools, fits): `huihui_ai/gemma-4-abliterated:12b` (7.6 GB, 128K). Suggested Ollama env, **not applied by this code**: `OLLAMA_CONTEXT_LENGTH>=32768`, `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0`. `OLLAMA_HOST` stays configurable. Hermes Agent (Nous Research) on Windows is a consumer of `http://{OLLAMA_HOST}/v1`.

Gemma 4 26B abliterated is 18 GB and the Ollama card says **25.8B** parameters, Q4_K_M. A squad note called it MoE with 4B active. That active count is not on the card, so it is not recorded as fact.

### Voice

- STT: faster-whisper `large-v3-turbo` plus Silero VAD (`vad_filter=True` in `scripts/phone-suite/stt_server.py`). Not Whisper base. Not Ollama. Catalog status RUNNABLE because the hub calls the sidecar. The process being up is a live check, not a claim in this file.
- Local TTS primary: Kokoro-82M. **PLANNED** (no caller in the hub).
- Local TTS CPU fallback: Piper voice `en_US-lessac-medium`. **PLANNED**.
- Cloud TTS: ElevenLabs. **EXTERNAL**. `lib/phone-suite/tts.ts` calls it only when `ELEVENLABS_API_KEY` is set and otherwise returns planned.
- Do not add XTTS-v2 (CPML non-commercial) or F5-TTS weights (CC-BY-NC).

### Tags not verified

- DPO-tuned Mixtral: no 8x7B DPO tag confirmed. `ollamaTag` null. Nearby hits were other shapes (for example a 2x7B laser-dolphin) and were not used.
- Whisper, Bark, Tortoise TTS, Stable Diffusion: no official library page (404). Not Ollama. Historical rows stay REFERENCE. Live STT is the faster-whisper entry.
- `library/mythomax` 404. The reference row uses the verified community tag `HammerAI/mythomax-l2:13b-q4_K_M` (7.9 GB).
- Qwen3-Coder abliterated tag pages show **no** capability badges, so `supportsTools` is UNVERIFIED (not recorded as false, and not recorded as true).
- Licenses are `apache-2.0` only where the Ollama tag page printed an Apache-2.0 license block. Everything else is UNVERIFIED. OmniCoder's card does print Apache-2.0 and arch `qwen35` at 9.41B; a separate upstream repo was not identified.

### Counts

RUNNABLE 19 · PARTIAL 0 · PLANNED 2 · REFERENCE 20 · EXTERNAL 1. PARTIAL is unused: incomplete voice paths are PLANNED or EXTERNAL, and the historical roster is REFERENCE.

| Name | Role | Ollama tag | Abliterated tag | Size GB | VRAM fit | Status | Thinking |
|---|---|---|---|---:|---|---|---|
| Qwen3 14B abliterated | chat | `huihui_ai/qwen3-abliterated:14b` | `huihui_ai/qwen3-abliterated:14b` | 9 | fits | RUNNABLE | yes |
| Qwen3 30B-A3B abliterated Q4_K_M | chat | `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` | `huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M` | 19 | offload | RUNNABLE | yes |
| Mistral Small 24B abliterated | chat | `huihui_ai/mistral-small-abliterated:24b` | `huihui_ai/mistral-small-abliterated:24b-instruct-2501-q4_K_M` | 14 | tight | RUNNABLE | no |
| Mistral Small 3.2 24B | vision | `mistral-small3.2:24b` | — | 15 | tight | RUNNABLE | no |
| Qwen3.8 27B | vision | `qwen3.8:27b` | `huihui_ai/Qwen3.8-abliterated:27b` | 18 | offload | RUNNABLE | yes |
| nomic-embed-text | embedding | `nomic-embed-text:latest` | — | 0.27 | fits | RUNNABLE | no |
| Gemma 4 12B abliterated | chat | `huihui_ai/gemma-4-abliterated:12b` | `huihui_ai/gemma-4-abliterated:12b` | 7.6 | fits | RUNNABLE | yes |
| Gemma 4 12B instruct (control) | chat | `gemma4:12b-it-q4_K_M` | `huihui_ai/gemma-4-abliterated:12b` | 8 | fits | RUNNABLE | yes |
| Qwen3.5 9B abliterated | chat | `huihui_ai/qwen3.5-abliterated:9b` | `huihui_ai/qwen3.5-abliterated:9b` | 6.6 | fits | RUNNABLE | yes |
| Gemma 4 26B abliterated | chat | `huihui_ai/gemma-4-abliterated:26b` | `huihui_ai/gemma-4-abliterated:26b` | 18 | offload | RUNNABLE | yes |
| Qwen3-Coder 30B-A3B abliterated Q4_K_M | coder | `huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q4_K_M` | `huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q4_K_M` | 19 | offload | RUNNABLE | no |
| Qwen3-Coder 30B-A3B abliterated Q3_K_M | coder | `huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q3_K_M` | `huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q3_K_M` | 15 | tight | RUNNABLE | no |
| Qwen3.5 9B OmniCoder abliterated | coder | `huihui_ai/qwen3.5-abliterated:9b-OmniCoder` | `huihui_ai/qwen3.5-abliterated:9b-OmniCoder` | 6.4 | fits | RUNNABLE | yes |
| gpt-oss 20B abliterated | chat | `huihui_ai/gpt-oss-abliterated:20b` | `huihui_ai/gpt-oss-abliterated:20b` | 14 | fits | RUNNABLE | yes |
| Qwen3.8 27B abliterated | chat | `huihui_ai/Qwen3.8-abliterated:27b` | `huihui_ai/Qwen3.8-abliterated:27b` | 18 | offload | RUNNABLE | yes |
| Qwen3.8 27B abliterated Q3_K | chat | `huihui_ai/Qwen3.8-abliterated:27b-q3_K` | `huihui_ai/Qwen3.8-abliterated:27b-q3_K` | 14 | tight | RUNNABLE | yes |
| Qwen3.6 35B-A3B abliterated | chat | `huihui_ai/Qwen3.6-abliterated:35b-a3b` | `huihui_ai/Qwen3.6-abliterated:35b-a3b` | 24 | offload | RUNNABLE | yes |
| DeepSeek-R1 14B abliterated | chat | `huihui_ai/deepseek-r1-abliterated:14b` | `huihui_ai/deepseek-r1-abliterated:14b` | 9 | fits | RUNNABLE | yes |
| faster-whisper large-v3-turbo + Silero VAD | stt | — | — | — | fits | RUNNABLE | no |
| Kokoro-82M | tts | — | — | — | fits | PLANNED | no |
| Piper en_US-lessac-medium | tts | — | — | — | fits | PLANNED | no |
| ElevenLabs | tts | — | — | — | no | EXTERNAL | no |
| LLaMA 2 | chat | `llama2:7b` | `llama2-uncensored:7b` | 3.8 | fits | REFERENCE | no |
| Mistral 7B | chat | `mistral:7b` | `dolphin-mistral:7b` | 4.4 | fits | REFERENCE | no |
| Mixtral 8x7B | chat | `mixtral:8x7b` | `dolphin-mixtral:8x7b` | 26 | offload | REFERENCE | no |
| DPO-tuned Mixtral | chat | — | — | — | no | REFERENCE | no |
| Dolphin-Mixtral | chat | `dolphin-mixtral:8x7b` | `dolphin-mixtral:8x7b` | 26 | offload | REFERENCE | no |
| Yi-34B | chat | `yi:34b` | — | 19 | offload | REFERENCE | no |
| Phi-2 | chat | `phi:2.7b` | — | 1.6 | fits | REFERENCE | no |
| TinyLLaMA | chat | `tinyllama:1.1b` | — | 0.62 | fits | REFERENCE | no |
| Zephyr 7B | chat | `zephyr:7b` | — | 4.1 | fits | REFERENCE | no |
| Nous Hermes | chat | `nous-hermes:13b` | — | 7.4 | fits | REFERENCE | no |
| MythoMax | chat | `HammerAI/mythomax-l2:13b-q4_K_M` | — | 7.9 | fits | REFERENCE | no |
| Code Llama | coder | `codellama:7b` | — | 3.8 | fits | REFERENCE | no |
| DeepSeek-Coder 6.7B | coder | `deepseek-coder:6.7b` | — | 3.8 | fits | REFERENCE | no |
| LLaVA | vision | `llava:7b` | — | 4.7 | fits | REFERENCE | no |
| MiniCPM-V 4.5 | vision | `openbmb/minicpm-v4.5:8b` | — | 6.1 | fits | REFERENCE | no |
| MiniCPM-o 2.6 | vision | `openbmb/minicpm-o2.6:8b` | — | 5.5 | fits | REFERENCE | no |
| Whisper | stt | — | — | — | fits | REFERENCE | no |
| Bark | tts | — | — | — | no | REFERENCE | no |
| Tortoise TTS | tts | — | — | — | no | REFERENCE | no |
| Stable Diffusion | image | — | — | — | no | REFERENCE | no |
