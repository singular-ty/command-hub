---
title: Brain and symbolic training
slug: brain
section: Surfaces
sectionOrder: 30
order: 40
status: PARTIAL
href: /brain
summary: Brain hemisphere, anti-drift, and SYMTRAIN. AXIOS the persona and the CUDA glyph trainer are not one finished system.
---

## What it does

`/brain` is the brain / hemisphere surface. Related routes include `/triadic`, `/harmonic-calibration`, `/symtrain`, `/glyphsnap`, and `/sigil-channel`. These cover local memory, anti-drift notes, and symbolic training tools.

## Status

**PARTIAL** (Truth Lens audit on AXIOS symbolic training; do not raise the badge).

- The AXIOS / Eye of Truth research UI at `/axios` is shipped. Its status route still advertises stubs, `lattice_sync` always false, and an opt-in `--demo` path.
- A real CUDA trainer exists on engines branch `feat/symtrain-cuda` (`8905e35`) with a documented G18 held-out run. That run was **not** re-measured in the audit. A dry-run `fake_metrics()` path still exists in `trainer.py`. Omniverse / Isaac remains **PLANNED**.
- Do not treat "AXIOS symbolic training is done" as a single green check.

## Prerequisites

- Optional: local engines checkout (`ENGINES_ROOT` / `SYMTRAIN_ENGINES_DIR`)
- Optional: `SYMTRAIN_PYTHON` and a GPU if you are actually training
- Ollama if the brain model mode points at a local tag

## Environment (names only)

`BRAIN_MODEL_MODE`, `BRAIN_OLLAMA_MODEL`, `BRAIN_EMBEDDER`, `BRAIN_EMBED_MODEL`, `BRAIN_DATA_DIR`, `BRAIN_HEMISPHERE_CMD`, `BRAIN_HEMISPHERE_JAR`, `ANTIDRIFT_AUDIT_FILE`, `S3V3N_SYMTRAIN_DIR`, `S3V3N_SYMTRAIN_TRAINER`, `SYMTRAIN_ENGINES_DIR`, `SYMTRAIN_PYTHON`, `S3V3N_OMNIVERSE_ADAPTER`, `GLYPHSNAP_DATA_DIR`, `SIGIL_CHANNEL_DATA_DIR`, `ENGINES_ROOT`

## Setup

1. Point `BRAIN_*` and `SYMTRAIN_*` at real local paths if you use those panels.
2. Treat demo / dry-run output as dry-run. Label live GPU metrics only when you just ran the trainer.

## How to verify

- `/brain` and `/axios` return 200
- If you train, use the CUDA trainer path and record the SHA, hardware, and held-out score. Do not quote historical numbers as a fresh result
- `lattice_sync` is false until a real sync exists

## Troubleshooting

- Placeholder metrics from `dry_run_train()` are not a model quality result
- Hemisphere JAR / command vars must point at files that exist on this machine
