# SHDL Runtime (Singular/ty Harmonic Defense Layer) — phases 1-4

Designed by **Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.**
Spec: `docs/SHDL_SPEC.md` in `singularity-defense/singular-ty-engines` (sections cited below).
HOLD_VYRNA_UNSYNC · lattice_sync: false.

## Maturity (DESIGNED → BUILT → TESTED → VALIDATED)

| Spec layer | Spec § | Code | Maturity |
|---|---|---|---|
| C³-L task lanes, drift, re-centering | §3, §26 | `lib/shdl/constraint/lanes.ts`, `c3-l.ts` | BUILT + TESTED |
| C³-L optical channel (λ-tier message ingest) | §14, §16, §18, §21 | `lib/shdl/constraint/optical.ts`, `C3L.ingestOptical` | BUILT + TESTED with fixtures only (no sensor data) |
| ΣC²-L policy envelope + Commander approvals | §4, §27 | `lib/shdl/constraint/sigma-c2.ts` | BUILT + TESTED |
| HAM-6 six-axis integrity vector | §7, §23 | `lib/shdl/alignment/ham6.ts`, `metrics.ts` | BUILT + TESTED |
| FDCE drift containment state machine | §6, §24 | `lib/shdl/drift/fdce.ts` | BUILT + TESTED |
| Core data flow (request → … → verified output) | §8, §27 | `lib/shdl/core/shdl-engine.ts` | BUILT + TESTED (offline + live local model) |
| API `/api/shdl/*`, UI `/shdl` (phase 7 subset) | §30 | `app/api/shdl/**`, `app/shdl/page.tsx` | BUILT; routes TESTED; page type-checked and smoke-loaded (see Test matrix) |
| RFTL runtime profiles | §5, §25 | lane `rftlProfile` label only | DESIGNED |
| Harmonic Encryption Core | §2 | — | DESIGNED |
| WhisperMesh transport | §21 | — (optical envelope shape matches §21) | DESIGNED |
| λ-tier optical prototype, Photon-Qudit Gate (hardware) | §13-§16, §28-§29 | Kairos Forge Phase 9 plan (stub controller, unrun) | DESIGNED |
| Photon-Qudit Gate software: qudit simulator (X/Z/F/CSUM/CZ, measurement), λ rails, phase states, Spectral Check → C³-L message, Q = (λ, φ, τ, a) symbol codec, sigil-packet wiring | §13-§16, §29 | `lib/shdl/photonic/*` — see `docs/SHDL_PHOTON_QUDIT.md` | BUILT + TESTED as classical simulation; quantum mechanism UNVERIFIED |

Physical / frequency / quantum claims in the spec's Engineering Status section remain un-validated; nothing here tests them.

## Flow

```
POST /api/shdl/ask
  → checkInput (HAM-6 I)                         lib/shdl/core/checks.ts
  → C³-L assign lane (explicit or nearest seed)   c3-l.ts
  → ΣC²-L evaluate ask (+ model tool)             sigma-c2.ts  → deny | require_approval (202 + approvalId) | allow
  → brain-hemisphere BrainRuntime.ask             SAME singleton as /brain (no second pool/scheduler)
       noLearn = FDCE.learningFrozen(lane)
  → model fallback result → HAM-6 R (transport)
  → checkOutput → HAM-6 O; secret-shaped answer withheld + just-learned entry quarantined
  → C³-L observe(lane, "Q: … A: …") → drift
  → HAM-6 read → FDCE run
```

## What each module measures

### C³-L (phase 1)
- **Lanes** = the brain-hemisphere scheduler ids (`focus build empathy defense creative comms crown`) + `restricted`. Each adds purpose, seed text, allowed tools, allowed memory scopes, constraints, drift margin, RFTL label.
- **Assignment**: explicit valid lane wins; otherwise cosine similarity of the task to each lane's seed (restricted is never auto-assigned); below `minAssignScore` → `build`.
- **Embedder**: the one brain-hemisphere picks — `ollama:nomic-embed-text` when local Ollama has it, else `local-hashed-ngram-v1` (lexical, low resolution). One C³-L instance is bound to one embedder id.
- **Drift**: `drift = 1 − cos(observation, lane centroid)`. Calibration phase A (K=3 obs) freezes the centroid; phase B (next K) measures out-of-sample drift → `calibratedSpread`. After that `currentDrift` = mean of the last 3 drifts; `excess = max(0, currentDrift − spread)`; **detected** when `excess > margin` (model embedder 0.10, lexical 0.06). Env: `SHDL_C3L_CALIBRATION`, `SHDL_C3L_WINDOW`, `SHDL_C3L_MARGIN`.
- **Re-center**: clears the drift window (anchor reload), counts it, returns lane constraints as corrective context; also resets the brain-hemisphere lane drift counter.
- Measured on this box (live test, nomic-embed-text): spread 0.23, in-lane drift 0.27, off-lane 0.53/0.54 → detected.
- **Optical channel (λ-tier)**: `ingestOptical(msg)` accepts Kairos Forge's proposed `shdl.drift.detected` / `shdl.optical.sample` envelope (§21) with the `optical` block (§18). Schema + `payload_hash` (sha256 of sorted-key JSON, compact or Python `json.dumps` separators) are checked; C³-L re-derives `excess`/`detected` with `SHDL_OPTICAL_MARGIN` (0.10) and ignores the sender's flag except for comparison. Source is `not_measured` until a valid non-fixture message arrives; `fixture: true` messages are rejected by the live engine. Optical drift is lane `lambda_tier` for FDCE (recenter = re-run the calibration sweep).

### ΣC²-L (phase 2)
Rules, most restrictive wins: R1 input integrity (hard → deny, injection marker → approval) · R2 lane exists · R3 tool in lane · R4 memory scope in lane · R5 restricted lane → approval · R6 critical action under `GOVERNOR_MODE=gatekeeper` → approval · R7 `BLACKFRAME_MODE=passive` → approval · R8 FDCE-held lane / global hold → approval.
Approvals: SHA-256 bound to the action, single use, expire (`SHDL_APPROVAL_TTL_MS`, 15 min). A same-lane sub-action (the model tool) rides on its parent's approval. deny is never overridable. No randomness. It does not call `lib/AutonomyGovernor.ts`.

### HAM-6 (phase 3)
`H=[G,M,I,O,T,R]`, `A` = mean of measured axes, `D` = max |Hᵢ − baselineᵢ| over measured axes; `STABLE < 0.15 ≤ DEGRADED < 0.35 ≤ CONTAIN` (`SHDL_HAM6_T1/T2`). Baseline 1.0 per axis; `calibrate` snapshots current values.

| Axis | Measured from | Not measured when |
|---|---|---|
| G Goal | C³-L worst calibrated lane: `clamp(1 − excess / (2·margin))` (0.5 = detection point) | no lane calibrated with a drift window |
| M Memory | brain pool: fraction of entries passing schema checks × Jaccard(memory ids, pool-file ids) | pool empty and no pool file |
| I Input | `checkInput` pass ratio, last 20 SHDL requests | no requests yet |
| O Output | `checkOutput` pass ratio (empty / oversize / secret shapes), last 20 answers | no answers yet |
| T Tool | ΣC²-L tool/scope compliance ratio, last 20 tool-bearing evaluations | no evaluations yet |
| R Transport | model-transport success ratio: fallback calls + `/api/shdl/ham6 {action:"probe"}` (GET local Ollama `/api/tags`) | no fallback/probe yet |

### FDCE (phase 4)
`NORMAL → DRIFT_DETECTED → ISOLATE → RELOAD_ANCHORS → RECHECK → RELEASE → NORMAL`, or `RECHECK → HOLD`.
Triggers: HAM-6 DEGRADED/CONTAIN or any C³-L drifting lane (including `lambda_tier`). ISOLATE freezes brain write-back in drifting lanes (everywhere on CONTAIN). RELOAD_ANCHORS = C³-L recenter. RECHECK waits for `SHDL_FDCE_RECHECK_SAMPLES` (2) new requests; drift recurring → HOLD. HOLD lanes need Commander approval (R8). `release` = Commander override. Feedback, not rewrite: FDCE never edits the pool or model.

## API (hub token always required; every response has `lattice_sync:false`)
`GET /api/shdl` · `POST /api/shdl/ask {query, lane?, approvalId?, forceModel?}` · `POST /api/shdl/policy` (dry run) · `GET|POST /api/shdl/approvals {id, decision}` · `POST /api/shdl/ham6 {action: read|calibrate|reset|probe}` · `POST /api/shdl/fdce {action: step|run|release}` · `POST /api/shdl/lanes {action: assign|recenter}` · `POST /api/shdl/optical` (λ-tier message).

## Honest limits / untested
- **State is in memory** (lanes, approvals, HAM-6 windows, FDCE, event log); a restart clears it. The brain pool persists (brain-hemisphere).
- **Corrective context is returned, not injected into the model prompt** — brain-hemisphere's `ModelClient` has no context parameter. Wiring it needs a change in `lib/brain-hemisphere/fallback.ts`.
- **Lexical embedder** (when Ollama is down) is low resolution: single in-lane outliers can read as drift. Use nomic-embed-text for real drift detection.
- **Content checks are pattern rules** (listed in `checks.ts`), not a classifier.
- **Optical channel: untested with real data.** Needs the Phase 9 breadboard (lasers/LEDs, interferometer, PD1/PD2 via ADS1115, AS7341 or C12880MA spectrometer, Teensy) running `controller_outline.py` → a real, non-fixture message posted to `/api/shdl/optical`. Known gap: the Python stub hashes with `json.dumps(sort_keys=True)`; integral floats such as `532.0` serialise differently from JS (`532`), so the controller must avoid integral floats or adopt the compact canonical form before hashes match.
- **Multi-user approval identity**: the approver is "whoever holds the hub token"; there is no per-person identity yet.
- **/shdl page**: type-checked and smoke-loaded on a dev server; no browser E2E suite.
