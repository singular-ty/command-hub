# Truth Lens

Compare how the same query is ranked across search engines and reference indexes from a **clean, unauthenticated session** (no cookies, no profile). Prefer official APIs. If an engine blocks or challenges you, **record it and back off** — this tool does not solve captchas, evade rate limits, or impersonate real users.

Design: [`docs/DESIGN.md`](docs/DESIGN.md) (also `docs/truth-lens/DESIGN.md` in the Command Hub repo).

License: **Apache License 2.0** — see `LICENSE` and `NOTICE`.
Designed by **Christian Wilford (s3v3n)**, Founder, Singular/ty Defense Solutions, LLC.
The search core does not need an AI model. Optional backends and recommended settings: [`docs/MODEL_SETUP.md`](docs/MODEL_SETUP.md).

## Install / run

From the command-hub repo (Python 3.11+, `requests`, `bs4`):

```bash
# on PATH for this shell
export PATH="$PWD/scripts/truth-lens:$PATH"

truth-lens query "Minoan labrys meaning"
truth-lens query --preset research --out ./out
truth-lens query --preset dossier --out /workspace/deliverables/truth-lens
truth-lens query "Peter crucified upside down" --count 10 --profile research
truth-lens operators "Schumann resonance frequency"
TRUTH_LENS_LLM=ollama OLLAMA_MODEL=llama3.1 truth-lens query "…" --expand
```

Equivalent:

```bash
python3 scripts/truth-lens/truth_lens.py query "…"
```

### Wrapping as a skill

A reusable skill should call the `truth-lens` executable (or `python3 …/truth_lens.py`) with `query`, pass the user's question as a positional string, and return `FINDINGS.md` plus `results.json`. Do not add captcha-solving, UA rotation, or decoy-query "personas." Optional flags to expose: `--preset`, `--profile`, `--compare-egress`, `--predict`, `--baseline`, `--claims`, `--engine`, `--count`, `--out`.

## Output (in `--out`, default `/workspace/deliverables/truth-lens`)

| File | What it is |
| --- | --- |
| `FINDINGS.md` | Readable report: lists, overlap, buried gems, follow-ups, drift |
| `results.json` | Raw result lists + metrics (real HTTP only; skips/blocks kept) |
| `ledger.jsonl` | Hypothesis loop: question → prediction → test → result → next questions |
| `puzzle-board.json` | Accumulating claim/source/engine graph (truth tags only if supplied) |
| `baselines/latest.json` | Canary snapshot for a later drift compare (`--baseline`) |

## Built-in presets

- `--preset research` — Minoan labrys, Schumann resonance, Project Serpo
- `--preset dossier` — those three plus key claims from the Pierce-the-T research dossier (Peter / inverted cross, secondary rainbow, Newgrange 110 Hz, Ahnenerbe Crete)

## Optional keys / egress

See `.env.example`. Without Brave/Mojeek/Bing keys those adapters are **skipped**, not scraped. `SEARXNG_URL` is self-hosted only. Non-direct egress (`tor`, `vpn`, SOCKS, a region map of *your* exits) **fails closed** if the proxy is missing.

## Hard limits

No captcha solving, no anti-bot or rate-limit evasion, no impersonation of real users. Challenges are data. Official APIs are preferred.

## What's built vs designed

Motive tags, the ledger, buried-gem finder, follow-up questions, puzzle-board merge, and canary *snapshot* are built. On-page tracker/ad audits, citation-chain parroting, scheduled drift, and a visual board are designed only. Decoy queries / "blend in until the captcha goes away" will not be built. Details: DESIGN.md §8.

## Operators and models

- `truth-lens operators "…"` prints deterministic OSINT recipes (`site:`, `filetype:`, quotes, minus, dates, archive.org). No HTTP, no model.
- `--expand` attaches those recipes to the report and, if `TRUTH_LENS_LLM` is `openai`, `ollama`, or `venice` and ready, asks the **AXIOS Eye of Truth** system prompt for extra follow-ups. If the backend is missing or errors, that is recorded; nothing is invented.
- Prompt file: `prompts/axios_eye_of_truth.md`.

## Setup / telemetry guides

Step-by-step, honest guides (including what cannot be fully disabled) and a copy-paste prompt for your own AI:

[`docs/setup/README.md`](docs/setup/README.md) — Windows, macOS, Linux, Android, iOS, local VMs (VirtualBox/KVM, Whonix, Tails, Qubes), and Google Cloud VM.

## Archetype lenses and anchors

```bash
# After a run:
python3 scripts/truth-lens/archetypes.py --results /workspace/deliverables/truth-lens/results.json --out /workspace/deliverables/truth-lens/archetypes

# Fourier anchors (glyph PNG + chord WAV + drift vs BEFORE):
python3 scripts/truth-lens/anchors.py snapshot --id PHASE --text-file notes.txt --out /workspace/deliverables/truth-lens/anchors
python3 scripts/truth-lens/anchors.py stitch --dir /workspace/deliverables/truth-lens/anchors
```

Five lenses (skeptic, mystic, historian, investigator, engineer) live in `prompts/archetypes/`. They are separate system prompts and compartments over the *same* real result lists.

## Commercial engines (legal paths only)

Truth Lens does not scrape Google/Bing/Brave HTML and does not solve captchas.

1. **Self-hosted SearXNG** — set `SEARXNG_URL` to a localhost instance (see `contrib/searxng/`). Upstream blocks are recorded as data. Mojeek is not requested through SearXNG because that adapter solves an Altcha CAPTCHA; use `MOJEEK_API_KEY` instead.
2. **Google Programmable Search** — set `GOOGLE_CSE_KEY` and `GOOGLE_CSE_CX`. Skipped if either is absent. A site-restricted CSE is not a Google web ranking.
3. **Manual browser capture** — drop JSON/CSV (fields: `query`, `engine`, `rank`, `url`, `title`) into a folder and merge:

```bash
truth-lens query --preset dossier --engine searxng --engine wikipedia --engine openalex --engine google_cse \
  --out /workspace/deliverables/truth-lens/round2 --manual /workspace/deliverables/truth-lens/manual
# or later:
truth-lens merge --results /workspace/deliverables/truth-lens/round2/results.json \
  --manual /workspace/deliverables/truth-lens/manual --out /workspace/deliverables/truth-lens/round2
```

Format: [`docs/manual-capture.md`](docs/manual-capture.md).


## opsearch and the operator canary

`python3 opsearch.py "site:patents.google.com intext:niobium superalloy" [--sources …] [--json]` is
an operator engine. It pushes operators to sources that support them, then re-applies every
operator locally, so an upstream that ignores them can't switch them off.
`cache:URL [before:YYYY-MM]` returns the nearest Wayback snapshot.
`python3 canary.py ingest|run|report` detects operator degradation per engine, egress and time.
See `docs/truth-lens/OPSEARCH.md`.
- `glyphs.py` — AXIOGLYPH: radicals → logoforms → glyph-space matching for the pattern memory (`AXIOS // GLYPH`). See `docs/truth-lens/GLYPHS.md`. Representation and retrieval only.
