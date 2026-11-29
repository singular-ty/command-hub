---
title: NEX
slug: nex
section: Surfaces
sectionOrder: 30
order: 15
status: PARTIAL
href: /nex
summary: Day-to-day local operator agent surface in the hub. It is not the whole EchoNexus platform.
---

## What it does

`/nex` is the NEX operator-agent surface in Command Hub (routes under `app/nex`, `app/api/nex`, `lib/nex`). NEX is the hands: it writes code, reads logs, and keeps operator memory. EchoNexus owns identity and context; GhostRelay owns model routing; Heimdall owns watchdog control.

## Status

**PARTIAL**. The route and tests for NEX exist in this repo historically (module map: TESTED on an earlier branch). This documentation does not claim a fresh authenticated run of the NEX loop on the current G18 image. Hermes, which often sits beside NEX as the local agent, was OBSERVED on the G18 as a **separate Windows process** — see [G18, Ollama, and Hermes](/docs/g18-ollama-hermes).

## Prerequisites

- Local Ollama or another configured model route
- Hub token for API calls

## Environment (names only)

`HUB_API_TOKEN`, `OLLAMA_BASE_URL`, `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`, `OLLAMA_MODEL`

## Setup

1. Confirm Ollama or the configured backend is up.
2. Open `/nex` and use a hub token for API actions.
3. Keep secrets out of the NEX chat transcript.

## How to verify

- `/nex` returns 200
- API calls without a token fail closed

## Troubleshooting

- If the page is 200 but the loop cannot reach a model, check Ollama on the host, not just the container
- Hermes config lives under `%LOCALAPPDATA%\hermes\` and is not modified by a hub compose restart
