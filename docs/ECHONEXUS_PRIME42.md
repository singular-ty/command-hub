# EchoNexus Prime 42 — merged into Command Hub

Source: GPT-recovered master architecture pasted by S3v3n on 2026-11-29 (t1350u), "merge it all with what we already have" (t1351u).
USER-ORIGINATED design (Christian Wilford / s3v3n). Merged and implemented with Grok Bot, 2026-11-29.
UI: `/echonexus` · API: `/api/echonexus` · config: `config/echonexus/*.yaml` · code: `lib/echonexus/*`.

Rule for this merge: extend what already runs, never fork it. Status labels: **RUNNABLE / PARTIAL / UI-ONLY / MISSING / PLANNED**.
Similarity (cosine, resonance, interference) is retrieval, not meaning or truth. Frequency/resonance words are labels, not auth.

## Locked naming (unchanged)

EchoNexus = umbrella platform · NEX = day-to-day local assistant · Heimdall = watchdog/router/API bridge · GhostRelay = provider/model relay ·
SignalFrame = message/event schema + workspace · WhisperMesh = voice/audio/comms/event bus + inter-AI envelope · MirrorNet = memory/reflection/offline knowledge ·
VaultSync / Ghostlight Vault = memory · Pulsar = scheduler · AXIOS = evidence/analysis agent (not the whole stack) · ΣC²-L = constraint/drift · Command Hub = operator UI.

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

## Still PLANNED (honest list)

Omniverse/Isaac Sim 3D training environment · ΣC³-L / Σ0–VANTAS / DREAMLATTICE · MirrorNet multi-node replication · standalone MCP server exposing the bridges · LM Studio / llama.cpp / vLLM / LocalAI runtimes · local Stable Diffusion · Aether-Lite client · multi-node BlackFrame.
