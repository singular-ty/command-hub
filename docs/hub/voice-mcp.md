---
title: Voice stack and MCP servers
slug: voice-mcp
section: Local AI
sectionOrder: 20
order: 40
status: PLANNED
summary: Researched offline voice pipeline and MCP shortlist. Nothing in this lane is installed or bridged yet. Watch the license traps.
---

## Status: PLANNED

Nova Prime's research note (sourced from `/workspace/build-notes/local-ai-research/REPORT.md`) describes a local phone-agent pipeline and a default-deny MCP shortlist. **Nothing in this lane is running on the G18 or in the hub.** Latencies and VRAM fit have not been measured. Heimdall's permission gates, which would front MCP calls, are also [PLANNED](/docs/heimdall).

## Planned voice pipeline

1. Twilio Media Streams WebSocket in (8 kHz mono μ-law — DOCUMENTED in Twilio docs)
2. Decode μ-law, resample to 16 kHz
3. VAD: Silero VAD
4. STT: faster-whisper `large-v3-turbo` (int8_float16, CUDA), English-only alternative `distil-large-v3.5`
5. LLM: a small local Ollama tag, leaving VRAM for STT/TTS
6. TTS: Kokoro-82M primary (Apache-2.0), Piper `en_US-lessac-medium` CPU fallback
7. Resample to 8 kHz μ-law back to Twilio
8. Optional cloud path: ElevenLabs with `ulaw_8000` output
9. Orchestration: Pipecat or LiveKit Agents

Hermes today is noted as using Whisper `base`, which is too weak for 8 kHz phone audio (INFERRED). The planned STT is `large-v3-turbo`.

### License traps (DOCUMENTED)

- **XTTS-v2 (Coqui CPML)** — non-commercial only. Do not ship.
- **F5-TTS weights** — CC-BY-NC-4.0. Do not ship.
- **Piper engine** (piper1-gpl) is GPL-3.0. Per-voice licenses vary (UNVERIFIED per voice).
- **Chatterbox** is MIT, but every output carries the Perth watermark.

## Planned MCP shortlist

Policy: default-deny, scoped roots, every call logged. Archived official reference servers (brave-search, github, gitlab, puppeteer, postgres, sqlite, slack, gdrive, redis, sentry, google-maps) must not be used.

| Need | Server |
|---|---|
| Filesystem | official `src/filesystem`, allow-listed dirs only |
| Git | official `src/git`, explicit repo roots |
| Fetch / Memory | official `src/fetch`, `src/memory` |
| GitHub | `github/github-mcp-server` (replaces archived reference) |
| Browser | `microsoft/playwright-mcp` or `ChromeDevTools/chrome-devtools-mcp` |
| Search (private) | `ihor-sokoliuk/mcp-searxng` + self-hosted SearXNG |
| Search (API) | Brave (key) or DuckDuckGo (no key) |
| SQLite | reference server archived; no maintained replacement was verified |

Standalone EchoNexus MCP remains **PLANNED**. Ghostlight's own MCP on `:8765` is a different process. See [Vault](/docs/vault).

## Environment (names only)

Voice: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` or `TWILIO_FROM_NUMBER`, `ELEVENLABS_API_KEY`, `OLLAMA_HOST`, planned `WHISPER_MODEL`, `TTS_ENGINE`

MCP (proposal / vendor names; not all are in `.env.example`): `GITHUB_PERSONAL_ACCESS_TOKEN`, `BRAVE_API_KEY` / `BRAVE_SEARCH_API_KEY`, `SEARXNG_URL`, `MCP_FS_ALLOWED_DIRS`

## Setup (planned, not executed here)

A future install would use a Python 3.11 venv, CUDA 12 + cuDNN for faster-whisper, Kokoro or Piper, and an orchestrator package. Do not treat these commands as already run on the G18.

## How to verify

There is nothing to verify on the host yet. When it lands, measure STT/TTS latency and VRAM with the LLM loaded, and confirm licenses before shipping a voice.

## Troubleshooting

- Do not start from non-commercial TTS weights
- A planned name missing from `.env.example` means the code path is not in this checkout
