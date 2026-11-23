# SHDL Photon-Qudit Gate — software layer (Phase 10 rebuild)

Designed by **Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.**
Spec: `docs/SHDL_SPEC.md` §13 λ-tier, §14 Phase Fringe, §15 Photon-Qudit Gate, §16 Spectral Check, §22 file tree (`photonic/`), §29 state model — in private `singularity-defense/singular-ty-engines` (commit `743f91c`).
Original source: the operator's ChatGPT thread of 2026-02-28 (four-state photon gate article → "IRONMIRROR // SIGMA C²-L ► SIGMA C³-L ► PHOTON-QUDIT GATE"). Full recovery notes: `/workspace/deliverables/photon-qudit/RECOVERY.md` on the build box.
HOLD_VYRNA_UNSYNC · lattice_sync: false.

## Truth labels

| Part | Maturity |
|---|---|
| Qudit state-vector simulator (`qudit.ts`) | BUILT + TESTED (classical numerical simulation, cross-checked against numpy) |
| λ rails / phase states / Spectral Check / Q-symbol codec | BUILT + TESTED (software) |
| Spectral Check → C³-L `lambda_tier` message | BUILT + TESTED — simulated readings are always `fixture: true`, never "measured" |
| Classical optical link (LEDs/lasers, interferometer, spectrometer) | DESIGNED — Phase 9 rig not built |
| Quantum qudit behaviour (single photons, entangling gate) | UNVERIFIED MECHANISM — no quantum hardware used |

Nothing in this directory creates, controls or measures photons.

## Files (spec §22 `photonic/` tree)

- `lib/shdl/photonic/qudit.ts` — d-level register (d = 2…64), dense state vector. Gates: generalised Pauli `X|j⟩=|j+1⟩`, `Z|j⟩=ω^j|j⟩`, Fourier `F`, `CSUM|j,k⟩=|j,k+j⟩`, controlled-phase `CZ|j,k⟩=ω^{jk}|j,k⟩` (the CPF operation the 2026-02-28 source describes for the TU Wien gate), diagonal phase gates; `apply1`/`apply2` on any qudit(s); Born-rule `probabilities`, `marginal`, collapsing `measure`/`measureAll`, non-collapsing `sample`; seeded `mulberry32` for reproducible statistics, CSPRNG by default; `oamBasis(d)` labels (d=4 → ℓ = −1, 0, +1, +2).
- `lib/shdl/photonic/lambda-rails.ts` — rail table + nearest-rail classification. Default rails 405 / 520 / 630 / 850 nm and Δλ tolerance 0.2 nm are the values in the source (520/630/850 listed, 405 suggested extra; "Δλ < 0.2 nm"). Kairos Forge's Phase 9 parts (532/525/639/850 nm) can be passed instead.
- `lib/shdl/photonic/phase-state.ts` — 0/90/180/270° steps (source, "at 36 Hz"), circular quantisation, `phaseFromIQ` for a coherent receiver.
- `lib/shdl/photonic/spectral-check.ts` — expected vs observed λ → accepted/drift; `toOpticalMessage` builds the envelope `C3L.ingestOptical` validates so the gate's drift feeds C³-L → FDCE (spec: "drift fed back to C³-L").
- `lib/shdl/photonic/photon-qudit.ts` — the gate: alphabet `Q_k = (λ, φ, τ, a)` with d = rails × phases × slots × amplitude levels (default 4×4 = 16, spec §14); encode / decode / verify with per-dimension accept bands (overlapping bands are refused); bytes ↔ base-d symbols; **sigil-channel packet** (glyph + tone + cymatic) → symbol stream and back, fail-closed on any unverified symbol (source: "each rail carries phase-encoded glyph packets"); SIMULATED Gaussian channel and symbol-error-rate/confusion matrix; bridge from symbol k to qudit basis |k⟩.
- `scripts/photon-qudit/numpy_reference.py` — independent numpy build of the same gates and identities; the test suite compares element-by-element.

Exported from `lib/shdl` as the `photonic` namespace. SHDL engine maturity map lists the software layer.

## Physics notes carried from the AXIOS Nov 15 audit

- A spectrometer or bare photodiode cannot read optical phase, and LED light is incoherent. Phase as a state dimension needs a coherent laser plus an interferometer or I/Q receiver. Until then phase inputs are simulated.
- As designed (LED/laser rails + spectrometer) the gate is a **classical** multi-dimensional modulation scheme, not a quantum gate. The qudit simulator is maths; it shows what the gates would do, not that hardware does it.
- Source 0.2 nm tolerance is far below LED linewidths (tens of nm); it only makes sense with narrow-line lasers and a fine spectrometer.

## Command Hub wiring

- **API** `GET /api/shdl/photon-qudit` — rails, phases, 16-symbol alphabet, cross-lock numbers, maturity labels. `POST /api/shdl/photon-qudit` with `action`:
  - `encode` (`text` | `bytesHex` | `symbols`, optional `phases` 2–16) → Q-symbols with λ/φ/τ/a;
  - `decode` / `verify` (`observations: [{lambdaNm, phaseDeg, slot?, amplitude?}]`) → per-symbol checks, bytes, UTF-8 text; `verify` returns 422 unless every symbol is inside its accept band;
  - `spectral` (`rail`, `observedNm`) → accepted/drift + C³-L `lambda_tier` message, always `fixture: true` (operator-entered, not a sensor);
  - `sigil_encode` (`label`, `vector`) / `sigil_decode` (`observations`) → sigil-channel packet ↔ gate symbols (no vector is invented server-side);
  - `channel` (`sigmaNm`, `sigmaPhaseDeg`, `trials`, `seed`) → SIMULATED symbol error rate + confusion matrix;
  - `simulate` (`d`, `n`, `init`, `ops: [{gate: X|Z|F|Fdg|PHASE|CSUM|CZ|MEASURE, q, q2?, power?, phasesDeg?}]`, `shots`, `seed?`) → amplitudes, marginals, measurements, counts (d^n ≤ 4096; CSPRNG unless seeded).
  - Hub auth required (`shdlAuth`), every response carries `HOLD_VYRNA_UNSYNC` / `lattice_sync: false`. Bad input → 400, failed verification → 422.
- **UI** `/shdl/photon-qudit` (sidebar → "Photon-Qudit Gate"; linked from `/shdl`): λ rails table, φ phase wheel, gate alphabet grid, encode/decode/verify, Spectral Check (FIXTURE badge), sigil ↔ symbols, SIMULATED channel SER, and a qudit simulator with a gate-program builder.
- **Maturity registry:** SHDL engine snapshot lists software `BUILT+TESTED (classical simulation)`, hardware `DESIGNED`, mechanism `UNVERIFIED`; `docs/progress/registry/project_registry.json` entry `photon-qudit-gate` moved to `TESTED` with that split in `maturity_note`.
- **AXIOS kernel §33:** the kernel's example label "PROJECT: IMPLEMENTED / TESTED" for the Photon-Qudit Gate should read **SOFTWARE: BUILT+TESTED / HARDWARE: DESIGNED / MECHANISM: UNVERIFIED**.
- Tests: `tests/shdl-photon-qudit-route.test.ts`.

## Not done

- No hardware rig and no measured readings; Spectral Check input in the UI is operator-entered (fixture).
- No real quantum backend was used.
