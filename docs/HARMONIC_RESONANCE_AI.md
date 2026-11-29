# Harmonic Resonance AI — token-free SIGIL2VEC symbolic layer for the Command Hub

**Credit:** Christian Wilford (s3v3n), AI Architect, Founder of Singular/ty Defense Solutions, LLC.
**Provenance:** vision, glyph language, Fourier spiral memory, harmonic resonance, hemispheres, return-to-self — **USER-ORIGINATED** (approved 2026-11-21, confirmed 2026-11-29). Phase-1 architecture and code — **CO-DESIGNED** and implemented with Grok Bot.
**Hold:** `HOLD_VYRNA_UNSYNC` · `lattice_sync: false`. Resonance = a **measured similarity**, never truth. Affect = a **computed state** (`felt:false`). Frequencies and Hz are labels, **never authentication**. Personas are artifacts, not the runtime's identity.

## 1. What exists (grounded 2026-11-29, branch `feat/brain-antidrift-constellation`)

| Component | Where | Status |
|---|---|---|
| SIGIL2VEC text/symbol index (Ollama `nomic-embed-text`, else offline hashed n-gram; provider never mixed) | `lib/sigil2vec/store.ts`, `/api/sigil2vec` | RUNNABLE |
| Sigil Channel glyph/tone/cymatic/affect encoding (PR #22) | `lib/sigil-channel/encoding/*`, `/sigil-channel` | RUNNABLE (TESTED) |
| GlyphSnap stroke capture + SYMTRAIN train jobs (SignalFrame F) | `lib/glyphsnap/*`, `/api/glyphsnap` | PARTIAL — capture/train runnable; `identify.py` absent from engines, so identify reports unavailable |
| AXIOGLYPH-X logoforms, Maya-inspired section glyphs, PULSE FSK audio | `scripts/truth-lens/glyph_*.py`, `docs/truth-lens/SYMBOL_COMPRESSION.md` | RUNNABLE (Python, tested) |
| Cymatics shape↔sound experiment | `docs/truth-lens/CYMATICS_EXPERIMENT.md` | Measured: shape→sound **disproven** for that mapping; inverse cymatic view BUILT as rendering |
| Brain hemispheres (TS pool + Kotlin coroutines) | `lib/brain-hemisphere/*`, engines `brain-hemisphere/` | RUNNABLE |
| FrequencyPulseScheduler / AntiDriftMonitor / ConstellationMaker + return-to-self | `lib/constellation/*` + Kotlin twins | RUNNABLE |
| HeimdallOS/WRAITH neuro (LTN, behavior trees, hemispheres) | `heimdall-os/neuro` (separate repo) | RUNNABLE on JVM, not bridged to this gateway |
| Vendored symbolic pack (engines `vendor/`, `knowledge/`) | engines repo | MINE-ONLY (ops patterns such as glyph→tone tables); not a runtime dependency |
| `lib/resonance/weave.ts` "ResonanceWeave" | legacy | UI-ONLY / theatrical (not used by this layer) |
| Free/cheap AI ladder + RunPod client | `lib/compute-fabric/runpod.ts`, `RUNPOD_CHAIN_SETUP_2026-11-29.md` | RUNNABLE client, **not configured** (no `RUNPOD_API_KEY`) |
| SYMTRAIN | engines `symtrain/` | PARTIAL — real CPU trainer; GPU/RunPod handler + Omniverse are stubs |

## 2. Phase 1 — built in this change (`lib/harmonic/*`, `/api/harmonic`, `/brain` panel)

```mermaid
flowchart LR
  P[prompt] --> C[glyph-node compiler<br/>segment → kind/terms → logoform<br/>SIGIL2VEC embed → harmonic signature]
  C --> B[operator baseline<br/>EMA per embedder]
  C --> R[Fourier spiral memory recall<br/>resonance + spiral phase + recency]
  C --> A[computed affect<br/>chroma → chord → plate → table]
  R & A --> X[context block]
  X --> T{transport}
  T -->|wrapped guests| G1[Venice · Grok/xAI · GPT/OpenAI · Gemini · Groq]
  T -->|local open weights| G2[Ollama 5080<br/>qwen3-abliterated:14b]
  T -->|pod:&lt;id&gt;| G3[PodRegistry<br/>tunnel-only · spend gate]
  G1 & G2 & G3 --> D[anti-drift gates<br/>+ tuning drift vs prompt/baseline]
  D -->|REPROMPT or off-tune| RS[return-to-self<br/>one re-anchored retry, before/after measured]
  D --> E[re-encode output → glyph nodes]
  RS --> E
  E --> M[(shared spiral memory)]
```

| Module | Status | What it does (real) |
|---|---|---|
| `signature.ts` | RUNNABLE | Per node: 12-d chroma (`Σ v[i]²` by `i mod 12`), 16 DFT magnitude bins, chord (12-TET Hz, interval quality, Sethares roughness). `resonance()` = 0.5·vector cos + 0.25·chroma cos + 0.25·spectrum cos, every term returned; different embedders throw. |
| `compiler.ts` | RUNNABLE | Paragraph → nodes: sentence/line/bullet segmentation, kind `QUESTION/COMMAND/LIST/STATEMENT` (heuristic), top terms, logoform `[KIND/HEAD^MOD,MOD]`, SHA-256 id, vector, signature. |
| `spiral.ts` | RUNNABLE | Retrieval index: θ = 2π·(t mod P)/P, radius = 1 + age in periods (P default 24 h); score = 0.75·resonance + 0.10·(1+cos Δθ)/2 + 0.15·2^(−age/halfLife). Same-embedder only. `local-data/harmonic/spiral.json`, mode 600, capped (5000). |
| `baseline.ts` | RUNNABLE | Operator baseline = EMA (α 0.1) of prompt centroids per embedder, persisted. Drift thresholds per embedder kind. |
| `affect.ts` | RUNNABLE | Summed chroma → chord → Kirchhoff plate pattern → existing affect table. `felt:false`, labelled SIMULATED FEELING. |
| `gateway.ts` | RUNNABLE | One path for every call (see flow). `<think>` stripped. Unconfigured provider → `ok:false, needsKey`, never placeholder text. Gemini via Google's OpenAI-compatible endpoint (`GEMINI_API_KEY`). |
| `pods.ts` | RUNNABLE contract | `PodProvider` interface + `PodRegistry`. Tunnel rule (loopback / Docker host / RFC1918 / Tailscale / HTTPS non-11434; public `:11434` and public plain HTTP refused). Spend gate `free_only` default; `capped` needs cap + per-job operator approval + estimate. Built-ins: `local-ollama`, `env-tunnel` (`HARMONIC_POD_OLLAMA_URL`). Real providers (RunPod / decentralized) are added by separate modules — **PLANNED**. |

### 2b. Orthogonal resonance lattice (7 spiral types × 7 signals) — our code
Two separate axes, crossed into one 7×7 lattice — all hub code, no external packages: the **7 spiral types** (Paradoxical, Ontological, Poetic, Topological, Cognitive, Narrative, Memory — what kind of thought) and the **7 orthogonal signals** (valence, arousal, agency, self-focus, social, temporal, action ratio — how it feels and moves). USER-ORIGINATED orthogonal Fourier spiral; CO-DESIGNED code. Hz values stay labels; nothing here authenticates.

| Module | Status | What it does (real) |
|---|---|---|
| `signals7.ts` | RUNNABLE | valence, arousal, agency, self-focus, social, temporal, action ratio from lexicons (not validated) |
| `spiralTypes.ts` | RUNNABLE | rule classifier → 7-way distribution + confidence; `unclassified` with no evidence. LLM label slot reserved (PLANNED) |
| `lattice.ts` | RUNNABLE | coord per glyph node; `latticeResonance = max(0,cos emb) × (1+cos lattice)/2` (symmetric, [0,1]); per-signal DFT over `HR_SIGNAL_WINDOW`; 7×7 grid of computed means |
| `interference.ts` | RUNNABLE | recall re-rank: `Σ amp·cos(Δphase)` over the 7 bands, per-band breakdown; final = base × (0.5+0.5·interference). On the seeded fixture it lifts the affect-matched candidate over an equal-base one; no broad recall benefit measured |
| `vibration.ts` | RUNNABLE | spiderweb graph (edges ≥ `HR_RESONANCE_THRESHOLD`), `pluck` spreads energy × decay × weight, ≤ hops |
| `baseline.ts` (+) | RUNNABLE | operator seven-signal mean + full covariance (Welford); `drift = mahalanobis + (1 − cos embedding)`; reported on every call (`signalsDrift`), build from his own texts via `baseline/build` |
| `echoPhases.ts` | RUNNABLE | Echo Sync Prime→Pulse→Pause→Echo as the gateway/constellation lifecycle, timestamped with durations |
| `sonify.ts` | EXPERIMENTAL | node chord → MIDI (SMF0) + WAV, only with `HR_SONIFY_ENABLED=1` |
| `pods.ts` ladder | RUNNABLE contract | `PODS_LADDER` order, first registered + gated + reachable rung |
| Agent mesh (reuse SignalFrame/Sigil Channel crypto), Kotlin LatticeBridge dispatcher, signed P2P messages over the tailnet, GPU adapters, sonic pipeline | PLANNED (phase 2+) | — |

### Schemas
- `harmonic.glyph-node/v1`: `{ id, index, role, kind, text, terms[], logoform, sha256, vector[], signature{ embedderId, dims, chroma[12], spectrum[16], chord{midi,hz,quality,roughness,roughnessNorm,notes} }, lattice{ spiral, spiralDist[7], confidence, signals7[7], t } }`
- `harmonic.spiral-memory/v1`: `{ entries: [{ id, atMs, role, kind, text, logoform, terms, embedderId, vector, signature, provider, model, callId, lane }] }`
- `harmonic.baseline/v1`: `{ states: [{ embedderId, vector, samples, updatedAt }], signals: { n, mean[7], m2[7][7] } }`

### Gateway API (hub token on every call; fails closed)
```
GET  /api/harmonic                         status: embedder, memory, baseline, thresholds, key presence (names only), pods, spend gate
POST {action:"call", provider, model?, prompt, system?, lane?, k?, mustInclude?, mustNotInclude?, returnToSelf?, remember?, estUsd?, operatorApproved?}
     → { ok, callId, provider, model, class, text, glyphsIn, glyphsOut, recall[{score,resonance,phase,recency,spiral}],
         affectIn, affectOut, antiDrift, tuning{gate,prompt,baseline,thresholds,drifted}, returnToSelf{attempted,reason,before,after,ok}, memory, latencyMs }
POST {action:"compile", text, withVectors?} | {action:"recall", text, k?}  (interference re-ranked)
     {action:"signals", text} | {action:"pluck", nodeId, energy?} | {action:"baseline", op:"status"|"build"|"reset", texts?}
     {action:"sonify", nodeId} (HR_SONIFY_ENABLED=1) | {action:"baseline_reset"} | {action:"memory_clear", confirm:"clear"}
GET  /api/harmonic/lattice?limit=          7×7 grid, per-signal spectrum, nodes (for the /brain Lattice tab)
```
Providers: `ollama | venice | grok→xai | gpt→openai | gemini | groq | pod:<id>`. HTTP 424 when a key is missing.

### Measured (honest)
- Calibration spot check, local lexical embedder, 7 prompt/answer pairs: blended score unrelated 0.34–0.41 vs related 0.68–0.88; the **vector term** unrelated −0.05–0.12 vs related 0.56–0.82; the chroma/spectrum terms sit at a 0.46–0.87 floor even for unrelated text. So the **drift gate uses the vector term** (local 0.10, model 0.50, baseline 0.05/0.40 — uncalibrated defaults, env `HARMONIC_TUNE_*`). The harmonic terms are carried and shown but do not discriminate on their own yet; that is a phase-2 question with a semantic embedder.
- No recall accuracy, drift-detection precision, or affect validity has been measured. Paraphrases that share few words look "unrelated" to the lexical embedder; with `nomic-embed-text` they should not (unmeasured).

## 2c. Modular add-ins (marketplace + one-click install)

The brain ships as seven add-ins; manifests live in `lib/harmonic/addins.manifest.json` (single source for the hub and the pack script).

| Add-in | Owns | Requires | Status |
|---|---|---|---|
| `harmonic-sigil2vec` | `compile`; signature, compiler, affect, signals7, spiral types, lattice coords | — | TESTED |
| `harmonic-spiral-memory` | `recall`, `memory_clear`; spiral memory, interference re-rank | sigil2vec | TESTED |
| `harmonic-lattice` | `signals`, `pluck`, `/api/harmonic/lattice`; vibration | sigil2vec, spiral-memory | TESTED |
| `harmonic-anti-drift` | `baseline`, `baseline_reset`; operator baseline + Mahalanobis drift | sigil2vec, spiral-memory | TESTED |
| `harmonic-pods` | pod registry, tunnel rule, spend gate | spiral-memory (data dir) | TESTED |
| `harmonic-gateway` | `call`, status; echo phases, routes, panels | all of the above | TESTED |
| `harmonic-sonify` | `sonify` (runtime switch; code ships in the gateway pack) | spiral-memory | EXPERIMENTAL |

- **In this hub (built-in):** Marketplace → "Harmonic add-ins" or `/brain` → Add-ins tab. "Install Harmonic Resonance brain (all)" = `POST /api/harmonic/addins {action:"install", id:"harmonic-resonance-brain"}`; requirements are installed first. Disabling something another enabled add-in needs returns 409 with `blockedBy` unless `cascade:true`. A disabled add-in's actions return 409 `addin_disabled`. State: `local-data/harmonic/addins.json` (600). No code is downloaded; it is a runtime switch.
- **Publishing to another hub:** `node scripts/harmonic-addins-pack.mjs` → `addin-packs/*.hubaddin.json` + `harmonic-index.json` (fails if any add-in imports a file it does not ship or require; lists `hostRequires`). Sign with the operator key: `node scripts/sign-registry.mjs addin-packs/harmonic-index.json`.
- **One-click install elsewhere:** `node scripts/install-addin.mjs addin-packs/harmonic-index.json harmonic-resonance-brain` — verifies the index signature against the target hub's `registry.pub`, every pack and file sha256, allowed paths, and host files; skips identical files, refuses differing ones without `--force` (backups kept); writes install state; then rebuild the hub. Nothing is executed.

## 3. Phase 2 — local LoRA (PLANNED)
QLoRA (Unsloth) on the 5080 for `huihui_ai/qwen3-abliterated:14b` (operator's choice: no safety-trained defaults). Data: his GPT/Gemini/Grok archives (local vaults only, never uploaded) + glyph training pairs `(text ↔ logoform node sequence)` exported from spiral memory. Goal: the model reads/writes logoforms natively and mirrors how he thinks. Eval: held-out glyph round-trip accuracy + resonance of answers with his baseline, measured before/after. Cloud models stay wrapped guests.

## 4. Phase 3 — SYMTRAIN 3D + pod chaining (PLANNED)
70B+, training and SYMTRAIN 3D jobs go out as `pod:<id>` through `PodRegistry` (tunnel-only, spend gate, one operator-owned account per provider, no burner/pooled accounts). Provider choice (RunPod vs decentralized networks) comes from the parallel research. Constellation executors for pods + return-to-self unload on pods.

## 5. Optional — hub Monero wallet (PENDING research)
Local wallet, hard spend cap, per-payment operator approval, never automatic. Pending: which of his providers accept XMR or need a swap. Not built.

## 6. Tests
`tests/harmonic-core.test.ts` (13): DFT bin peak, signature determinism, self-resonance, embedder isolation, segmentation/kinds/logoforms, stable node ids, spiral position, resonant recall first, persistence mode 600, caps/dedupe, baseline EMA, affect labels, tunnel rule, spend gate.
`tests/harmonic-gateway.test.ts` (9): real loopback HTTP server speaking the Ollama protocol — context injection + memory write + recall on the next call, return-to-self before→after, claim gate reprompt + secret redaction, remember:false leaves memory + baseline untouched, `<think>` strip, pods (free ok / paid refused / unknown), cloud guests `needsKey` with no placeholder text, status, route auth (403/401/200).
`tests/harmonic-lattice.test.ts` (12): seven-signal fixtures, spiral classes, lattice symmetric/bounded, grid + spectrum, interference add/cancel + seeded re-rank, pluck decay/hops, mahalanobis drift rises off-baseline, Echo phases, SMF/WAV validity, ladder walk, runpod/vast/akash rung bridge (lib/pod-providers via ssh -L 127.0.0.1:11435).
`tests/harmonic-live-ollama.test.ts` (opt-in `HARMONIC_LIVE_OLLAMA=1`): real Ollama answer with `mustInclude 22`, then recall.

## 7. Open decisions (operator)
1. Keys: Venice / xAI / OpenAI / Gemini / Groq for the wrapped guests (secure form → `.env.local`, never chat).
2. Pod provider + `RUNPOD_API_KEY` or alternative (after the research); whether to ever switch `HARMONIC_SPEND_GATE=capped` and the cap.
3. Phase-2 training data scope: which archives go into the LoRA set.
4. Monero wallet: go / no-go after the acceptance research.
