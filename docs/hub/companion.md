---
title: Companion and Device Bridge
slug: companion
section: Surfaces
sectionOrder: 30
order: 10
status: PARTIAL
href: /companion
summary: Device Bridge and Companion Assistant are shipped hub routes. Live chat and permission gates are not fully verified.
---

## What it does

`/companion` is the Device Bridge landing (phone camera, mic, and telemetry toward the hub). `/companion/assistant` is the Companion Assistant UI. `/api/companion/status` is a public status route.

There is no separate "Grok Bot companion Page" outside the hub. These routes are the shipped surface.

## Status

**PARTIAL** (Truth Lens audit). Pages return 200. Companion-assistant and bridge unit tests passed on the audited tree (68/68). On FORTUNE, `/api/companion/status` returned `ok: true`, `authRequired: true`, `secureMode: false`, `tokenConfigured: true`, `liveSessionCount: 0`. Live assistant *chat* was not exercised (auth). Device Bridge was up but idle.

Companion **permission gates** (`lib/companion/permissions/*`, confirm tokens, kill switch, workspace jail) are **doctrine / PLANNED** — not built in this checkout. Confirm, when it lands, is **human-only** in the hub UI (single-use, exact args, short expiry). Companion, MCP, and other agents must not be able to confirm. See [Heimdall](/docs/heimdall).

Docs that claim companion calls EchoNexus `checkBridge()` in-process were **not** backed by an import in `lib/companion*` at audit time. Bridge policy is enforced when callers go through `/api/echonexus`.

## Prerequisites

- Hub running on HTTPS for a real phone PWA (localhost is acceptable for lab)
- `HUB_API_TOKEN` pasted into the companion client
- A paired device for Device Bridge sessions

## Environment (names only)

`HUB_API_TOKEN`, `SECURE_MODE`, `COMPANION_DATA_DIR`, `COMPANION_ASSISTANT_DATA_DIR`, `ADB_SHELL_ENABLED`

Planned (not in `.env.example` yet): `COMPANION_KILL_SWITCH`, `COMPANION_WORKSPACE_ROOT`, `COMPANION_CONFIRM_HMAC_KEY`.

## Setup

1. Open `/companion` on the phone, add to home screen if you use the PWA, paste the hub token, and pair.
2. Hub viewer: `/companion/hub-view`. Assistant UI: `/companion/assistant`.
3. Details: `docs/COMPANION_BRIDGE.md` and `docs/COMPANION_ASSISTANT.md` in the repo.

## How to verify

- `GET /companion` and `/companion/assistant` return 200
- `GET /api/companion/status` returns JSON with `ok` and session counts (no token required)
- A live session count greater than zero is the only honest signal that a device is connected

## Troubleshooting

- **secureMode false** — the running hub is not in secure mode (OBSERVED on the G18 lab image)
- **liveSessionCount 0** — Device Bridge is idle, not failed
- **Do not** treat a 200 on the HTML page as a completed live chat test
