---
title: Phone and voice
slug: phone-voice
section: Surfaces
sectionOrder: 30
order: 20
status: PARTIAL
href: /phone-suite
summary: Phone Suite and related UIs are shipped. A live offline phone agent line is still PLANNED.
---

## What it does

The hub has phone-related surfaces for authorized devices:

- `/phone-suite` — Graphene/ADB phone suite
- `/offsec/phone` — scrcpy + ADB for an authorized device
- `/ai-caller` — caller-bridge related UI
- `/voice` and `/handsfree` — Voice Bus / hands-free phases
- `/phone-voice` has returned 200 on some running images, but this documentation branch's tree did not contain `app/phone-voice/page.tsx` when inventoried

## Status

**PARTIAL** overall: UIs exist. The **live phone-agent line** (Twilio Media Streams in, local STT/TTS out) is **PLANNED**. Truth Lens noted that BUILD_LOG described the companion-brain line as planned, with add-in registry `PENDING_SIGNATURE`. Nova's voice-pipeline design is also **PLANNED** and has not been installed or latency-tested on the G18. See [Voice stack and MCP](/docs/voice-mcp).

A live line still needs a provisioned Twilio number and, if you use the optional cloud TTS path, an ElevenLabs key. Those are configuration facts, not a claim that calls already work.

## Prerequisites

- Authorized test device or emulator
- Optional: Twilio account (trial number required for real calls)
- Optional: local STT/TTS (planned) or cloud TTS

## Environment (names only)

`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL`, `PUBLIC_BASE_URL`, `PUBLIC_MEDIA_STREAM_URL`, `CALLER_OWNER_NAME`, `CALLER_DAILY_CAP`, `CALLER_MAX_CALL_SECONDS`, `CALLER_BRIDGE_PORT`, `CALLER_CONFIRM_SECRET`, `CALLER_LLM_PROVIDER`, `CALLER_STT_PROVIDER`, `CALLER_TTS_PROVIDER`, `PHONE_SUITE_WORKSPACE`, `WHISPER_LOCAL_URL`, `ADB_SHELL_ENABLED`

Unmerged Stack Health also refers to `PHONE_STT_URL` (not in this checkout's `.env.example`).

## Setup

1. For ADB/scrcpy panels, install platform-tools on the host and connect only devices you own or are authorized to test.
2. For the caller bridge, set the Twilio names in `.env.local` and start `npm run caller:bridge` only when you intend to take a real, consented call.
3. Do not point offensive phone tooling at third parties.

## How to verify

- The phone-suite page loads (200)
- ADB sees the authorized device (`adb devices`) when that path is in use
- A real call is the only verification for the live line — and that line is still PLANNED

## Troubleshooting

- **Firefox hides voice input** — Firefox has no `webkitSpeechRecognition`. Use Chromium for browser speech, or wait for the offline pipeline.
- **No audio to Twilio** — a trial account still needs a Twilio phone number; an auth token alone is not enough.
- **Do not ship XTTS-v2 or F5-TTS** — non-commercial licenses. See the voice page.
