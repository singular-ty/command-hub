---
title: AXIOS and Truth Lens
slug: axios-truth-lens
section: Defense and method
sectionOrder: 40
order: 20
status: PARTIAL
href: /axios
summary: Research and evidentiary UIs are shipped. Demo paths and symbolic training stay labeled honestly.
---

## What it does

`/axios` is the AXIOS / Eye of Truth research UI. `/truth-lens` is the Truth Lens method surface. Together they are the evidentiary analysis tools in the hub: structured findings, glyph/method notes, and (separately) symbolic training work described under [Brain](/docs/brain).

## Status

**PARTIAL** (Truth Lens audit). Pages return 200. The AXIOS status route still advertises stubs, `lattice_sync` always false, and an opt-in demo. Authenticated status was 401 without a token. Symbolic CUDA training is a different codebase path and is also only PARTIAL.

Keep evidence classes visible: OBSERVED, DOCUMENTED, INFERRED, UNKNOWN. Do not silently promote a label. The Nov-23 kernel ladder and later share ladders stay separate until the operator diffs them.

## Prerequisites

- Optional Python tools via `TRUTH_LENS_PYTHON` / `TRUTH_LENS_REPO_ROOT`
- Optional local data dirs
- Optional local or proxied LLM for analysis, never required to open the UI

## Environment (names only)

`TRUTH_LENS_EGRESS`, `TRUTH_LENS_PROXY`, `TRUTH_LENS_EXIT_CLASS`, `TRUTH_LENS_EXIT_REGION`, `TRUTH_LENS_EXITS_FILE`, `TRUTH_LENS_PROFILE`, `TRUTH_LENS_LLM`, `TRUTH_LENS_DATA`, `TRUTH_LENS_MEMORY`, `TRUTH_LENS_RESONANCE_DIR`, `TRUTH_LENS_PYTHON`, `TRUTH_LENS_REPO_ROOT`, `HOLD_VYRNA_UNSYNC`

## Setup

1. Open `/axios` or `/truth-lens`.
2. Point data and Python vars at real local paths if you use the tools.
3. Treat `--demo` output as demo.

## How to verify

- `/axios` and `/truth-lens` return 200
- `/api/engines/axios/status` without a token returns 401
- `lattice_sync` reports false until a real sync exists

## Troubleshooting

- Empty person/material/money schemas are BUILT, not a completed analysis
- Do not mix Liberation-frequency experiments with a blind AXIOS protocol without flagging contamination
