---
title: Harmonic add-ins
slug: harmonic
section: Surfaces
sectionOrder: 30
order: 90
status: PARTIAL
href: /harmonic-calibration
summary: Harmonic calibration, lattice flags, and pod-ladder cost hooks. Spend gates stay off until configured.
---

## What it does

`/harmonic-calibration` and related harmonic / resonance libraries are the add-in layer for local "lattice" flags, optional sonification, and pod-ladder cost hooks used by the compute overflow path.

## Status

**PARTIAL**. The page and env hooks exist. Do not treat resonance numbers, vibration hops, or pod cost estimates as measured on the G18 unless you just ran a labeled test. Paid pod rungs stay behind the spend gate.

## Environment (names only)

`HARMONIC_DATA_DIR`, `HARMONIC_LOCAL_MODEL`, `HARMONIC_SPEND_GATE`, `HARMONIC_SPEND_CAP_USD`, `HARMONIC_POD_OLLAMA_URL`, `HARMONIC_POD_COST_PER_HOUR_USD`, `HARMONIC_POD_COST_PER_HOUR_USD_RUNPOD`, `HARMONIC_POD_COST_PER_HOUR_USD_VAST`, `HARMONIC_POD_COST_PER_HOUR_USD_AKASH`, `HARMONIC_POD_TUNNEL_PORT`, `HR_LATTICE_ENABLED`, `HR_SIGNAL_WINDOW`, `HR_RESONANCE_THRESHOLD`, `HR_VIBRATION_DECAY`, `HR_VIBRATION_HOPS`, `HR_BASELINE_PATH`, `HR_SONIFY_ENABLED`, `PODS_LADDER`, `SPEND_GATE_MODE`

## Setup

Leave `HR_LATTICE_ENABLED` and spend-gate names at their defaults until you intend to use them. Point `HARMONIC_DATA_DIR` at a gitignored local path.

## How to verify

- `/harmonic-calibration` returns 200
- With no pod keys and a free_only policy, paid rungs stay unavailable

## Troubleshooting

- Unknown cost must be refused under `free_only`
- Sonification is optional (`HR_SONIFY_ENABLED`) and should fail quiet if audio is blocked
