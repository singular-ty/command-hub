# Companion harmonic sigil · Mark Star anchors · 3D constellation

Branch `feat/companion-harmonic-sigil` (from approved restyle 3cc3deb). HOLD_VYRNA_UNSYNC. Affect is a **SIMULATED FEELING — computed state, not felt emotion**. Personas and frequencies are design language, not authentication.

User-originated design: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Co-designed and implemented with Grok Bot.

## Data flow
`POST /api/companion/ai {action:"message"}` → `companionTurn` (lib/companion-ai/engine.ts) → HarmonicGateway result → `buildSigilState` (lib/companion-ai/sigil.ts) → `result.sigil` in the NDJSON `done` event plus an in-process "latest" copy → `GET /api/companion/sigil`. If the sigil can't be computed, the field is `null`. A failure here never breaks the chat turn.

## Field → visual (all IMPLEMENTED + TESTED)
| Visual | Driven by | Formula |
|---|---|---|
| Header plate (44 px) and panel plate (176 px) | `affect.chord` → MIDI → `cymaticFromTone` → `computePattern(grid 32)` | Kirchhoff plate energy E(x,y)=Σ aₖ² uₖ²; sand drawn where E < 0.12·max, opacity 1−E/0.12. `sandFraction` equals `affect.sandFraction` (test). |
| Fourier spiral | gateway `recall[]` hits | θ = 2π·((atMs mod P)/P), r = 1 + turnsAgo (P = spiral period, 24 h default); dot radius 2 + 4·score; "now" at r = 1 |
| Resonance waveform | chord note frequencies fₖ (Hz) and plate amplitudes aₖ (root 1.0, others 0.8) | y(t)=Σ aₖ sin(2π fₖ t)/Σaₖ over 2 cycles of the lowest note. The phase advances in real time divided by (dominantHz × 2), so the root cycles once every 2 s. The divisor is printed. Static under prefers-reduced-motion. |
| Dominant Hz | highest-amplitude plate mode (the root) | — |
| 7×7 lattice heatmap and cell | reply glyph nodes' `LatticeCoord` | grid[i][j] = mean spiralDist[i]·signals7[j] (`latticeGrid`); cell = argmax \|grid\| (row-major on ties); an all-zero grid gives no cell ("lattice —") |
| `lane C³-L/<id>` | `C3L.assign(prompt)` on the local lexical embedder | nearest lane seed by cosine (lib/shdl/constraint/c3-l.ts) |
| `drift` | `C3L.observe(lane, prompt+reply)` | 1 − cos(observation, lane centroid). The first 2K observations (K = 3) are calibration, shown as `cal n/6`. Held in memory and reset on restart. |
| Glyph chips | `glyphsOut[].logoform` (SIGIL2VEC) | first 4 in the header, 8 in the panel |
| prompt resonance / return-to-self | `tuning.prompt.vector`, `returnToSelf` | measured cosine; similarity is not truth |

## Mark Star (save button)
`POST /api/companion/sigil {action:"mark"}` uses the same chat-level guard as companion messages (hub token, or loopback trust on the hub machine). It snapshots the latest state: timestamp, affect, chord, frequencies, cymatic grid plus a server-rendered SVG plate, spiral phase and recall coordinates, lattice cell and vector14, C³-L lane and drift, glyphs, model, and the sha256 of the reply (not the reply text).
- Store: `$COMPANION_DATA_DIR/anchors.enc`, AES-256-GCM. The key is HKDF-SHA256(companion memory key, "companion-ai/anchors/v1").
- Integrity (TESTED):
  - A wrong key, truncated store or corrupt payload raises `AnchorStoreError` and returns HTTP 500. It is never an empty list, and the write is refused.
  - A missing key with an existing store is an error. A key is never generated over an existing store.
  - A missing store with a `.bak` present is an error.
  - Writes are atomic (tmp + fsync + rename + dir fsync), keep `.bak` of the previous copy, and are serialised in-process (5 concurrent saves leave 5 anchors).
- Anti-drift link: the anchored reply becomes the constellation AntiDriftMonitor known-good baseline `companion:anchor`. That link is in memory only and is replaced by the next Mark Star.

## Constellation (/constellation, sidebar "Constellation (3D)")
Stars are placed with x = (col−3) + 0.3·cos θ, z = (row−3) + 0.3·sin θ, y = 1.5·(at − firstAt)/P. The view auto-scales when the stack is taller than 4 units. Anchors with no lattice cell sit in the column at x = −4.5. The live "now" marker uses the same formula. Its dashed link to the latest anchor is labelled with the return-to-self distance d = (1 − cos(vector14_now, vector14_anchor))/2. Hover or click a star to see its plate (re-rendered from the stored grid), affect, chord, cell, lane and glyphs. The GB-78 task-constellation deploy / anti-drift / return-to-self panel sits below the view, restyled to the hub icon layer.

## PLANNED / limits
- C³-L lane state and the "latest" sigil are per-process: they reset when the container restarts. After a restart, the header shows "no reply since hub start" until the next reply.
- signals7 and spiral-type rules are lexicon heuristics and have not been validated.
- The anchor's anti-drift baseline is not re-registered after a restart. That is PLANNED and would need persisting reply text, which is avoided on purpose.
