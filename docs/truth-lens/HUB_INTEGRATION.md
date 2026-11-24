# Truth Lens + AXIOS in the Command Hub

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

The whole Truth Lens research stack (S3v3n Method + AXIOS kernel upgrades) is a first-class hub module.
Python in `scripts/truth-lens/` stays the single source of truth for every evidence rule; the hub spawns it
with a fixed argv (no shell), validated targets, contained run directories and hard timeouts.
Research tools and AXIOS upgrades only — novel / book deliverables are not part of the hub.

## Routes

| Page | What it shows |
|---|---|
| `/truth-lens` | Hunt loop (§32), evidence grading, AXIOS console, negative space, pattern board, memory, module maturity, ENGAGEMENT_ONLY gate, method docs |
| `/axios` | AXIOS // command deck: every kernel §28 command with the §29 `:: AXIOS RECON ::` output, negative space, contradiction scan, disconfirm, pattern board, case song + drift (`SONG`: start/end/return players, glyphs, drift vs noise floor, residue), memory, verbatim kernel |

| API (hub token, fail closed) | Method | Calls |
|---|---|---|
| `/api/truth-lens/status` | GET | module inventory + live maturity (missing files ⇒ `NOT_BUILT`), kernel hash, available commands |
| `/api/truth-lens/kernel[?doc=…]` | GET | kernel integrity + §0–§42 index; doc text (kernel, kernel map, method, method map, design, opsearch, this file) |
| `/api/truth-lens/runs` | GET | saved hunt dirs (bundled fixture `fixtures/runs/US10144532B2` + `$TRUTH_LENS_DATA`) |
| `/api/truth-lens/axios` | POST `{command,target,runDir?,live?,move?}` | `axios.py` (all commands incl. `RESONANCE` / `PATTERN_BOARD` when present) |
| `/api/truth-lens/hunt` | POST `{target,live:true,iterations?,absence?,deeper?}` | `hunt.py` (always live, explicit confirm) |
| `/api/truth-lens/evidence` | GET / POST | `hub_bridge.py taxonomy` / `grade` (no silent promotion, 0.0–1.0 confidence, §21 tier) |
| `/api/truth-lens/memory?q=` | GET | `hub_bridge.py recall` (append-only, hash-chained; `NO VERIFIED MEMORY FOUND`) |
| `/api/truth-lens/song?file=` | GET | case-song WAV / glyph PNG from a `SONG` or `OSINT_RECON` result (`.wav`/`.png` only, contained to the data roots) |
| `/api/truth-lens/patterns` | GET | resonance `board.json` / `field.json` (kanban columns, noise floor, top matches) |
| `/api/truth-lens/engagement` | GET / POST | ENGAGEMENT_ONLY gate status / ladder check against a hub engagement scope |

## Safety + honesty rules carried into the hub

- Offline by default: graph commands render `--from-run` a saved hunt. Live is an explicit operator tick; `hunt` requires `live:true`.
- Live runs stay polite: robots.txt, budgets, blocks logged as data, never retried under another identity.
- `MEMORY_UPLOAD` takes inline JSON only (never a server path). Run dirs must resolve inside the run roots.
- ENGAGEMENT_ONLY UA / client-hint option (`engagement.py`): off by default; three stages (env `TRUTH_LENS_ENGAGEMENT_SPOOF=1` → active, in-window hub scope naming the target → attestation `authorized under scope <id>`). The hub only *checks* the gate; it never sends traffic with it, and the research path always uses the research UA.
- `SONG` keeps one case dir per target (`$TRUTH_LENS_DATA/hub-runs/song/<case>`) so start/end/return stamps accumulate; drift counts only above a seeded bootstrap noise floor.
- Pattern-board scores are measured cosine similarity vs a shuffled noise floor; matches are HYPOTHESIS proposals; CONFIRMED needs a new source.

## Environment

| Var | Default |
|---|---|
| `TRUTH_LENS_DATA` | `/workspace/deliverables/truth-lens` |
| `TRUTH_LENS_MEMORY` | `$TRUTH_LENS_DATA/axios/memory.jsonl` (same file the CLI uses) |
| `TRUTH_LENS_RESONANCE_DIR` | `$TRUTH_LENS_DATA/resonance` |
| `TRUTH_LENS_PYTHON` | `python3` (needs `requests beautifulsoup4 numpy pillow` for live/resonance) |
| `TRUTH_LENS_REPO_ROOT` | `process.cwd()` |

## Tests

`tests/truth-lens-hub.test.ts` (vitest, runs in CI `npm test`): catalog ↔ `axios.py` parity, argv/containment validation,
kernel hash, plus real offline Python runs over the bundled fixture (skipped only if python3 cannot import the tools).
