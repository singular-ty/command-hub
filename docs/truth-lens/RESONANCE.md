# AXIOS Resonance Pattern Engine

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

## What this is (honestly)

This is **similarity matching over encoded structural features**.

Each investigative pattern extracted from a hunt / `OSINT_RECON` / Journey-2 run becomes a typed
record with provenance back to the evidence. From that record we build a fixed-length feature
series (structural flags + a hashed vocabulary of the *shape*, with patent numbers and dates
stripped), take its rFFT, and store the wrap-safe spectral vector. The same coefficients are drawn
as a Fourier-epicycle glyph (PNG + SVG) and played as a short tone (WAV) — the same machinery as
`anchors.py`. A constellation map places every pattern by a 2-D SVD of those vectors; a "song of
the case" stitches the tones in cluster order.

**"Resonance" / "pull" / "feeling" = a measured cosine similarity** on that vector, compared with a
noise floor from independently permuted (shuffled) feature series. Frequencies are a
**representation** of the feature spectrum. They are not physics, not intuition, and not a claim
about acoustic phenomena in the world. When a match sits above the floor, the engine proposes a
pivot and a hypothesis, labelled `HYPOTHESIS`, never silently promoted (kernel §7).

## Pattern kinds

| Kind | Source |
| --- | --- |
| `CONTRADICTION_SHAPE` | graph `contradictions[]` (subject-free evidence strings + span) |
| `NEGATIVE_SPACE_SIGNATURE` | `negative_space.json` absences (expected / observed shape) |
| `TIMELINE_GAP` | negative-space "no recorded event between A and B (N years)" |
| `TERMINOLOGY_DRIFT` | `shadow_drift_trace.json` shifts, if present |
| `COOCCURRENCE_MOTIF` | ≥2 patents sharing inventor+assignee; plus per-subject *case signatures* (the set of shapes on one entity) |
| `CLAIM_GRADE` | Journey-2 `run.json` claim grades (support / contra chains) |

Every pattern carries `provenance[]` back to the edges / contradiction / absence records / claim
citations it came from. Kernel §38: every edge answers *why*.

## Matching

1. Encode every pattern (structural always; optional local `nomic-embed-text` averaged in at
   0.7 / 0.3 when reachable — labelled in the output).
2. Noise floor = q99 of 1000 pairwise similarities of independently *permuted* feature series
   (structure destroyed, value distribution kept). Seeded, deterministic.
3. Cross-kind baseline reported beside it (pairs of different kinds).
4. Ranked matches return: score, margin over floor, shared features that explain the hit, a
   generated `WHY ARE THESE CONNECTED?` question, a base-rate note (how many subjects in the field
   carry the same shape), and — when above the floor and subjects differ — a `HYPOTHESIS` proposal
   with a pivot and a disconfirm step. Proposals are also written into the append-only memory as
   `CLAIM` items in state `HYPOTHESIS`.

## Kanban

Columns: `SIGNAL → PATTERN → RESONANT MATCH → TESTING → CONFIRMED / KILLED`.

- Auto placement: open contradictions → `TESTING`; match above floor → `RESONANT MATCH`; DISPROVEN
  claims → `KILLED`; otherwise `PATTERN` / `SIGNAL`.
- Operator moves are **appended** (`record: board`); nothing is rewritten.
- `CONFIRMED` raises `SilentPromotion` unless a **new** source url/ref is supplied. A resonance
  score is never proof.

## Commands

```text
python3 axios.py "AXIOS // RESONANCE :: US10144532B2" --from-run DIR [--journey2 TARGETS_DIR] [--embed]
python3 axios.py PATTERN_BOARD US10144532B2
python3 axios.py PATTERN_BOARD US10144532B2 --move pat:… CONFIRMED --why "…" --source https://…
```

Outputs land under `/workspace/deliverables/truth-lens/resonance/`: `board.html`, `board.json`,
`constellation.png`, `case_song.wav`, `glyphs/`, `tones/`, `resonance.json`,
`resonance_memory.jsonl`.

## ENGAGEMENT_ONLY UA spoof (not used by Grok Bot)

`engagement.py` exposes a configurable User-Agent / client-hints / session-UUID helper for
**authorized pentest engagements**. Off by default. Unlocks only after the staged ladder
(env flag → active in-window scope → per-action attestation), same pattern as
`lib/offsec/scope-ladder.ts`. Labelled `ENGAGEMENT_ONLY`.

**Grok Bot's research / canary / OSINT_RECON path never calls it.** Blocks stay logged as data;
nothing is retried under another identity from this bot.

## AXIOS // SONG :: case — start / end / return songs + drift (`song.py`)

```text
python3 axios.py "AXIOS // SONG :: US10144532B2" --from-run DIR                 # auto: all three phases from one run
python3 axios.py SONG US10144532B2 --from-run RUN_A --phase start --out CASE   # stamp START now…
python3 axios.py SONG US10144532B2 --from-run RUN_B --phase end   --out CASE   # …END in a later session
python3 axios.py OSINT_RECON US10144532B2 --from-run DIR                      # writes the same artifact to OUT/song/ (--no-song skips)
```

- **start** = seed state (hunt iteration-1 log, or an explicit stamp). **end** = full state at the end of the recon.
  **return** = the seed scope looked at again afterwards (seed nodes + every link among them now + contradictions touching them).
- **Song** per phase = chord of the state's structural spectrum (`anchors.render_wav`) + one tone per pivot pattern
  extracted from that state (`resonance.extract_from_run` / `encode`), stitched (`anchors.stitch_wavs`). `arc.wav` = start → end → return.
  Deterministic: same state, same bytes.
- **Drift** = cosine distance of wrap-safe spectral vectors (`resonance.wrap_safe`; text channel `anchors.wrap_safe_unit`) — no raw
  phase angles, so no ±π jumps. It counts only above a **noise floor**: q99 of distances between a state and bootstrap resamples of
  its own elements (seeded, 200 trials). An **unrelated level** (shuffled-structure baseline, same method as the resonance floor) marks
  where two states look like different cases.
- `drift.json`: `drift_score` (start→end), `residue_score` (start→return), verdicts (`MOVED` / `BELOW_FLOOR` / `BEYOND_UNRELATED`;
  `SNAPPED_BACK` / `RESIDUE`) and the residue items (links later work attached to the seed). Residue is not automatically contamination; check each item.
- Hub: `/axios` → *Case song + drift* panel; `POST /api/truth-lens/axios {command:"SONG", target, runDir, phase?}`; media through
  `GET /api/truth-lens/song?file=` (hub token, `.wav`/`.png` only, contained to the data roots).

US10144532B2 (bundled run): start 18 nodes → end 273; drift 0.1846 vs floor 0.0438 → MOVED (unrelated ≥ 0.7965);
residue 0.0277 → SNAPPED_BACK structurally, with 21 seed links added later listed for review.
