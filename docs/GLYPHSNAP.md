# GlyphSnap: capture your own hand-drawn sigils

**Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.**
Built 2026-11-15 on branch `feature/glyphsnap`. Before this, GlyphSnap was DESIGNED only
("draw/upload → GlyphSnap → SIGIL2VEC"); there was no code.

## Maturity

| Part | Path | Maturity | Evidence |
|---|---|---|---|
| Canvas capture page (pen / touch / mouse via Pointer Events, phone layout) | `app/glyphsnap/page.tsx` | **TESTED** (emulated phone, touch) | Headless Chromium, 390×844 @3x, CDP touch events: drew Σ, saved, identified. Screenshots in `docs/evidence/glyphsnap/`. Not yet tried on a physical phone |
| Server-side stroke rasteriser + PNG encoder (32×32 / 64×64) | `lib/glyphsnap/raster.ts` | **TESTED** | PNG decodes and pixels round-trip; deterministic |
| Dataset store (strokes + PNGs + SHA-256 + capture metadata) | `lib/glyphsnap/store.ts` | **TESTED** | Starts empty; rejects empty / dot / off-canvas / unknown label; tamper → unverified |
| Labels: the operator's glyph set + custom labels | `store.ts` (`DEFAULT_LABELS`, `labels.json`) | **TESTED** | |
| Per-class counts + minimum-per-class gate (default 20, hard floor 5) | `store.trainingReadiness`, engines `captures.check_minimum` | **TESTED** | Enforced in both hub and trainer |
| "Train on my captures": approved job, never automatic | `lib/glyphsnap/train-jobs.ts`, `/api/glyphsnap` | **TESTED** | Needs a single-use Commander token bound to the job + dataset fingerprint; refuses a changed dataset |
| Real CPU training on captures → verified pack → fabric registry | engines `train_real.py` (`glyphsnap_captures`) | **TESTED** end to end | vitest e2e runs the real trainer (skipped, not faked, without engines env) |
| Live identify through SIGIL2VEC | `lib/glyphsnap/identify.ts` → engines `identify.py` | **TESTED** | Uses only a SHA-256-verified pack; says which pack and data source |
| Upload an image instead of drawing | — | **DESIGNED** | Not built. Drawing only for now (no strokes exist for uploads) |
| Accuracy on the operator's real sigils | — | **UNTESTED** | Needs his captures: ≥20 per label drawn on /glyphsnap |

## How to use

1. Run the hub with an API token (`HUB_API_TOKEN`), or `HUB_OPEN_LAB=1` for a local lab.
   Enter the token in the page's token box; it is kept in the browser session only.
2. Open `/glyphsnap`, pick a label (Σ Δ Ω Φ Ψ λ π ∞ Θ ∇ ⊕ ∴, or add a custom one), draw, then **Save**.
   Each save stores `strokes.json`, `glyph64.png`, `glyph32.png` and `meta.json` (SHA-256 of every file, timestamps,
   pointer types, stroke/point counts, duration, canvas size, DPR).
3. Watch the per-class bars. When every label you want is at the minimum, press **Train on my captures…**.
   This writes a LessonPack and queues a job as `awaiting_approval`. Nothing trains yet.
4. Press **Approve & run (CPU)**. The page asks the hub for a single-use Commander token
   (`POST /api/commander/token`: action `glyphsnap train`, target `glyphsnap-job:<id>`, ref = dataset SHA-256),
   then starts the job. The hub needs `COMMANDER_TOKEN_SECRET` (≥32 chars) set; without it, approval fails closed.
5. When the job completes it shows test/val accuracy, per-class test accuracy and per-class counts. The pack's
   checkpoint, metrics and lesson are registered in the compute-fabric artifact registry (`/sigpod`, `GET /api/sigpod?action=trained_packs`).
6. **Identify** mode: draw something and press Identify. It returns top-3 labels with probabilities and the 3 nearest
   stored captures (cosine on the 128-D SIGIL2VEC embedding). It uses your newest captures pack. Before you have one, it
   uses SIGIL2VEC's default pack, which is trained on printed procedural glyphs, and the page says so.

## Environment

| Var | Purpose |
|---|---|
| `GLYPHSNAP_DATA_DIR` | Dataset root (default `local-data/glyphsnap`, gitignored) |
| `SYMTRAIN_ENGINES_DIR` | singular-ty-engines checkout with `symtrain/python/train_real.py` + `identify.py` (falls back to `../singular-ty-engines`, `/workspace/singular-ty-engines`) |
| `SYMTRAIN_PYTHON` | Python with numpy, pillow, jsonschema (default `python3`; on the build box: `/workspace/symtrain-venv/bin/python`) |
| `COMMANDER_TOKEN_SECRET` | Required to approve training |
| `COMPUTE_FABRIC_DATA_DIR` | Where trained-pack artifacts are registered |

## Data layout

```
<GLYPHSNAP_DATA_DIR>/captures/gs_<32hex>/{meta.json, strokes.json, glyph64.png, glyph32.png}
<GLYPHSNAP_DATA_DIR>/labels.json  lesson-packs/<job>.json|.log  packs/<runId>/  jobs.json
```

Dataset fingerprint (shared with engines `captures.dataset_sha256`):
`sha256( for captures sorted by id: "<id>\t<label>\t<png64 sha256>\n" )`.

## Tests

`npx vitest run tests/glyphsnap-*.test.ts` gives 16 tests. The real end-to-end test needs
`SYMTRAIN_ENGINES_DIR=… SYMTRAIN_PYTHON=…`; it is skipped otherwise. The test strokes (circle / cross / zigzag)
are generated in temp dirs for pipeline testing only. They are never written to the operator's dataset, and the page
never pre-fills drawings.

## Not tested here

| Item | Why | What testing needs |
|---|---|---|
| Physical phone / stylus | No device attached to the build box (old Pixels retired) | Open `/glyphsnap` on a phone over the hub's LAN/tunnel URL and draw with finger and stylus |
| Accuracy on the operator's sigils | No captures exist yet | ≥20 drawings per label, then one approved job. Report per-class test accuracy |
| Upload path | Not built | Image upload → server-side decode → same 64×64 framing |

The hub `docs/progress/BUILD_LOG.md` / `TEST_MATRIX.md` are not edited on this branch, to avoid colliding with the
in-flight NEX/vision branch, which edits them. Entries are in the engines repo's `docs/progress/` and this file.
