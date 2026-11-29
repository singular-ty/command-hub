---
title: Compute and overflow ladder
slug: compute
section: Surfaces
sectionOrder: 30
order: 50
status: PARTIAL
href: /compute
summary: Local-first compute router, SigPod fabric, and a spend-gated overflow ladder.
---

## What it does

`/compute` is the AI pool / backend router. `/sigpod` is the compute fabric (local nodes, model registry, route log, optional RunPod endpoint). `/signalframe/compute` and `/compute-pay-phone` are related spend-gated / pod surfaces. The intended overflow order is local, then a private tunnel, then paid seats behind a spend gate.

## Status

**PARTIAL**. Compute fabric and overflow-ladder unit tests exist in this repo. Cloud and RunPod lanes should be treated as unconfigured until keys and spend caps are set. A "free_only" default means paid seats must stay off. Do not report a paid pod as runnable without a live, consented check.

Kairos Forge as a deploy/release engine is **PLANNED** and is not this page. See [Deploy and sync](/docs/kairos-deploy).

## Prerequisites

- Local Ollama or another local backend for the first rung
- For paid rungs: a spend cap, and network policy that only exposes loopback tunnels

## Environment (names only)

`COMPUTE_BACKENDS`, `COMPUTE_ROUTER_POLICY`, `COMPUTE_SPECULATIVE`, `COMPUTE_WARM_ON_START`, `COMPUTE_JOB_CONCURRENCY`, `COMPUTE_LOCAL_CONCURRENCY`, `COMPUTE_RUNPOD_CONCURRENCY`, `LM_STUDIO_BASE_URL`, `LLAMACPP_BASE_URL`, `VLLM_BASE_URL`, `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT`, `RUNPOD_ENDPOINT_URL`, `RUNPOD_BASE_URL`, `RUNPOD_MODEL`, `RUNPOD_WEBHOOK_SECRET`, `COMPUTE_FABRIC_DATA_DIR`, `COMPUTE_FABRIC_NODES`, `HARMONIC_SPEND_GATE`, `HARMONIC_SPEND_CAP_USD`, `SPEND_GATE_MODE`, `PODS_LADDER`

Unmerged quota flags: `CLOUD_QUOTA_EXHAUSTED`, `CURSOR_WEEKLY_QUOTA` (see [Stack Health](/docs/stack-health)).

## Setup

1. Leave paid keys unset to stay on local backends.
2. If you enable RunPod / Vast / Akash, set a spend cap first and prefer an SSH local-forward, not a public expose.
3. Recreate the hub process after env changes.

## How to verify

- `/compute` and `/sigpod` return 200
- With no cloud keys, the UI should show those seats as unconfigured, not healthy
- Overflow-ladder tests in the repo cover policy, not your live bill

## Troubleshooting

- A missing RunPod key is an unavailable seat, not a failed local model
- Unknown cost must be refused under `free_only`
