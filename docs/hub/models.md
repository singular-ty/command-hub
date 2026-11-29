---
title: Models and EchoNexus registry
slug: models
section: Local AI
sectionOrder: 20
order: 20
status: PARTIAL
href: /echonexus
summary: Local model registry, live presence probes, and the still-unmerged /api/models loader.
---

## What it does

EchoNexus is meant to be the platform layer for identity, model selection, and constraint integration. The model registry describes local chat, coder, reason, embed, and (later) image/audio roles, then probes Ollama for what is actually installed.

## Status (do not over-badge)

- **PARTIAL** (Truth Lens audit): registry files, `/echonexus` UI, and `/api/echonexus` exist on the EchoNexus merge work; unit tests passed on that tree. Authenticated live presence merge was not re-fetched (401 without a token). IMAGE role is still PLANNED. AUDIO is EXTERNAL (phone/voice), not a local Ollama model.
- **`GET /api/models` loader** (new `lib/models/registry.ts` work): **PLANNED** until that PR merges. Do not document it as live.
- Standalone EchoNexus MCP server: **PLANNED**.
- This documentation branch was inventoried from `fix/gb76-home-shell`, which **did not contain** `app/echonexus/page.tsx`. Some running images have still returned 200 for `/echonexus` (OBSERVED by NEX and Truth Lens). Treat "page is on this exact checkout" and "page answered on :3100" as separate facts.

## Prerequisites

- Ollama running on the host (see [G18, Ollama, and Hermes](/docs/g18-ollama-hermes))
- Hub env `OLLAMA_BASE_URL` (or the host's `OLLAMA_HOST`) pointing at that daemon
- `HUB_API_TOKEN` for `/api/echonexus`

## Environment (names only)

`OLLAMA_BASE_URL`, `OLLAMA_URL`, `OLLAMA_MODEL`, `OLLAMA_OPS_MODEL`, `OLLAMA_EMBED_MODEL`, `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`, `LM_STUDIO_BASE_URL`, `LLAMACPP_BASE_URL`, `VLLM_BASE_URL`, `HUB_API_TOKEN`

LM Studio, llama.cpp, vLLM, and LocalAI seats are **PLANNED** as first-class registry backends.

## Setup

1. Start Ollama on the host.
2. Pull only tags you intend to run (examples already on the G18 are listed on the G18 page).
3. If `/echonexus` is in the image you are running, open it and use a token for API calls.
4. Do not assume `/api/models` exists until that PR is merged.

## How to verify

- `GET http://127.0.0.1:11434/api/tags` returns 200
- `GET /api/echonexus` without a token returns 401
- If the `/api/models` route is absent, that is expected until the registry PR lands — do not treat a 404 as an Ollama failure

## Troubleshooting

- **Thinking HTTP 400** — `mistral-small3.2:24b` and `huihui_ai/mistral-small-abliterated:24b` reject think/reasoning params (OBSERVED).
- **HTTP 400 on long chain context** — a 4096-token context bug was fixed in `f009e49` on the EchoNexus branch; a running image built earlier may still lack that fix.
- **Ollama unreachable must be reported as unknown/unavailable**, never as "installed."
