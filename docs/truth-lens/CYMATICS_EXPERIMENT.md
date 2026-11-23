# Cymatics / shape–sound experiment — we tried it, and the data decides

*Truth Lens · AXIOGLYPH-X · owner request t967u, 2026-11-23.* Question: USER-ORIGINATED by Christian Wilford
(s3v3n): "don't call shape–sound resonance dead before testing it." Experiment: CO-DESIGNED and IMPLEMENTED by Grok
Bot. Code: `scripts/truth-lens/glyph_cymatics.py`. Tests: `test_glyph_cymatics.py` (11). Raw numbers:
`/workspace/deliverables/truth-lens/cymatics/cymatics_correlations.json`. The images are in the same folder.

## What was asked

1. Give each glyph a sound derived from its own geometry.
2. Let real plate physics turn that sound into a Chladni figure.
3. Measure whether the figure looks like the glyph, compared with a null.
4. Test the reverse (bouba/kiki): do spiky glyphs go with high or harsh sounds, and round glyphs with low or smooth?

## Method (fixed before the first run)

**Plate (real physics, solved numerically).**
- A 0.24 m square steel plate, 1 mm thick (E = 200 GPa, ν = 0.3, ρ = 7850 kg/m³), on a 48 × 48 cell-centred grid
  with free (Neumann) edges.
- Modes come from a numerical eigen-solve of the discrete Laplacian. Frequencies use the Kirchhoff plate dispersion
  ω = √(D/ρh)·k². The first modes match the analytic values within 0.1% (41.6, 83.3, 166.6 and 208.3 Hz; a test
  checks this).
- Approximation, stated: these are the modes of the squared Laplacian, which matches a real free plate's eigenvalue
  relation but not its exact boundary terms. A real free-edge plate's figures differ in detail.
- Driven, damped steady state (ζ = 0.02) from a point drive at the centre, like a Chladni vibrator. An off-centre
  drive is run as a sensitivity check.
- Sand collects where the time-averaged energy E is lowest, so the figure is the sand density −log E.

**M1: glyph → sound** (the owner's suggested mapping):
- **Strokes → partials:** one partial per stroke, with amplitude proportional to stroke length.
- **Stroke angle → frequency:** straight strokes at angle θ get f = 220·4^(θ/180) Hz (220–880 Hz).
- **Round strokes:** f = 110·(1+r) Hz, where r is the radius fraction.
- **Symmetry → harmonicity:** if the glyph is mirror-symmetric (IoU with its mirror ≥ 0.8), every partial snaps to a
  harmonic of 55 Hz.

**M2: physics ceiling ("inverse cymatics").** For each glyph, search a 600-tone bank (50–4000 Hz) for the up-to-3
tones whose figure best resembles the glyph. No sound mapping can beat this on this plate.

**Metrics and nulls.**
- Primary metric: Pearson r between the blurred glyph mask and the sand density.
- Secondary metrics: IoU at matched area, and log-Hu-moment distance.
- Null: 10 000 permutations, scoring glyph i against the figure of glyph j's sound. One-sided, α = 0.01.
- Confound controls for the 616-glyph lexicon: permute only within the same stroke count, the same stroke count and
  frame, or the same stroke count and ink-density quintile.

**Reverse test (bouba/kiki).** Spearman ρ between glyph angularity and the M2 chord's pitch centroid and roughness
(Plomp–Levelt/Sethares), against a permutation null. M1 is not used here: it has "round = low" built in, so the test
would be circular.

## Results (measured)

| test | n | own | null mean ± sd | z | p | verdict |
|---|---:|---:|---:|---:|---:|---|
| M1 radicals, centre drive (primary) | 81 | r = −0.090 | −0.070 ± 0.008 | −2.36 | 0.99 | **no signal** (slightly *worse* than chance) |
| M1 radicals, off-centre drive | 81 | 0.051 | 0.072 ± 0.010 | −2.04 | 0.98 | no signal |
| M1 radicals, IoU / Hu distance | 81 | 0.037 / 23.7 | 0.038 / 21.0 | — | — | no signal |
| M1 lexicon, plain permutation | 616 | 0.081 | 0.074 ± 0.001 | +7.07 | <0.001 | looks significant, but see the next rows |
| … only within the same stroke count | 616 | 0.081 | 0.079 | +2.95 | 0.002 | shrinking |
| … within the same stroke count and frame | 616 | 0.081 | 0.083 | −1.61 | 0.95 | **gone** |
| … within the same stroke count and ink quintile | 616 | 0.081 | 0.081 | +0.24 | 0.41 | **gone** |
| M2 ceiling, best ≤3 tones | 81 | r = 0.47 mean, 0.77 max | 0.13 (other glyphs) | +15.6 | <0.001 | the plate *can* draw a glyph-like figure if the sound is fitted to the glyph |
| Reverse: angularity vs M2 pitch centroid | 81 | ρ = −0.06 | ±0.11 | — | 0.57 | no signal |
| Reverse: angularity vs best single tone | 81 / 616 | ρ = 0.14 / 0.07 | ±0.11 / ±0.04 | — | 0.19 / 0.08 | no signal |
| Reverse: angularity vs M2 roughness (exploratory) | 81 | ρ = +0.37 | ±0.11 | — | 0.0007 | an apparent effect … |
| … pre-registered replication on held-out lexicon glyphs | 240 | ρ = −0.008 | ±0.065 | — | 0.55 | **did not replicate** |

The lexicon's plain-permutation "signal" comes from **complexity matching**. Glyphs with the same frame or the same
number of strokes get similar sounds *and* look alike, so a glyph matches sounds from its own class. Once the null
holds frame and ink constant, the own-sound advantage disappears.

The radical roughness effect comes from the search picking **near-duplicate tones** (e.g. 277 + 275 Hz). That is a
way to boost one mode's amplitude, and close tones register as "rough". Angular radicals got such pairs more often
(ρ = −0.37 with minimum tone spacing). It did not replicate on 240 held-out glyphs, so it is treated as chance or a
search artifact. Frames (OBSERVED, IMPLEMENTED) get the highest M2 fits because sand also piles up at plate edges;
the enclosure benefits from an edge effect, not a match of meaning.

## Verdict (labelled)

- **"A glyph's own stroke-derived sound makes the plate draw that glyph"** is **DISPROVEN for this mapping and plate.**
  It scored at or below chance on radicals, and the lexicon signal disappeared under confound controls. Other
  mappings or plates are untested; M2 shows the ceiling for any mapping on this plate.
- **Bouba/kiki through plate physics (spiky → high or harsh):** **UNVERIFIED.** There was no pitch effect. The
  roughness effect was exploratory, looks like a search artifact, and failed replication. (Human bouba/kiki
  *perception* is a real, well-replicated effect; it lives in people, not in plate acoustics.)
- **Inverse cymatics is real and BUILT.** For any glyph we can compute a 3-tone chord whose Chladni figure resembles
  it (mean r ≈ 0.44–0.47, glyph-specific at z = 15.6). The sound is *derived from* the shape; the shape does not
  contain it. That makes a legitimate **cymatic view**: `glyph_cymatics.cymatic_view(glyph)` returns the chord,
  the figure PNG and the chord WAV, labelled "BUILT (rendering; physical claim UNVERIFIED)".
- **We tried, we measured, and we kept what held up:** the cymatic view as a rendering and mnemonic layer, next to the
  tone glide and the PULSE data-over-audio channel. The tone glide is still metaphor; PULSE is real engineering.

## Deliverables

- `cymatics_contact_sheet.png`: each glyph, the sand figure of its M1 sound, and the best-fit (M2) figure, with r
  values and frequencies.
- `cymatics_correlations.json`: every number above, plus a per-radical table (partials, tones, r).
- `views/`: cymatic view (PNG + chord WAV) for CONTRA, `DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]` and the section glyph.

## Not done / next tries (DESIGNED)

- Hub console "cymatic view" toggle: DESIGNED (the Python function exists; the UI is not wired).
- Other plates and edges (circular, clamped; true free-plate biharmonic FEM), other M1 mappings (e.g. an angle
  histogram → modal indices), and a human study of whether people match glyphs to their M2 chords above chance.
