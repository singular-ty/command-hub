---
title: Heimdall
slug: heimdall
section: Defense and method
sectionOrder: 40
order: 10
status: PARTIAL
href: /heimdal-terminal
summary: Health probes and the unified router are real. Companion permission gates are doctrine and not built yet.
---

## What it does

Heimdall is the defensive / watchdog plane. In the hub that includes health probes, a handshake, a unified model router (`lib/echonexus/heimdall.ts` on the EchoNexus merge), the Heimdal terminal UI, and planned companion permission gates.

## Status

Treat these as separate rows:

| Piece | Badge | Notes |
|---|---|---|
| Health probes, handshake, unified router, overflow tests | **PARTIAL** | Code + unit tests are real (Truth Lens audit). Live health *payload* and a live `heimdallCall()` were not obtained (401 without a token). Restart execution remains designed, not executed. |
| Companion permission gates (`lib/companion/permissions/*`) | **PLANNED** | Doctrine only. Threat model is documented at the squad review path; enforcement code has not landed. Confirm is **human-only**. Kill switch and workspace jail are planned. |
| EchoNexus standalone MCP | **PLANNED** | Policy YAML in the hub is not a standalone MCP server. |

`secureMode: false` was OBSERVED on the G18 companion status. Do not describe the live lab image as running the full permission layer.

## Prerequisites

- `HUB_API_TOKEN` (and optional Heimdall-specific tokens) for privileged routes
- Optional engines root and health dir for probes

## Environment (names only)

Existing: `HEIMDALL_API_ENDPOINT`, `HEIMDALL_API_KEY`, `HEIMDALL_HANDSHAKE_SHA256`, `HEIMDALL_MEMORY_KEY`, `HEIMDALL_LOG_KEY`, `HEIMDALL_SUBSYSTEM_TOKEN`, `HEIMDALL_PYTHON_SHA256`, `HEIMDALL_HEALTH_DIR`, `HEIMDALL_ENGINES_ROOT`, sensor and witness names listed on the [environment](/docs/environment) page, `AUDIT_LOG_DIR`, `AUDIT_LOG_HMAC_KEY`, `HUB_API_TOKEN`, `SECURE_MODE`

Planned (not in this `.env.example`): `COMPANION_KILL_SWITCH`, `COMPANION_WORKSPACE_ROOT`, `COMPANION_CONFIRM_HMAC_KEY`

Open risk to carry forward: confirm-mint must be a human-only path and must not reuse a single hub bearer that can also mint or approve its own Commander tokens.

## Setup

1. Keep privileged Heimdall routes behind the hub token.
2. Do not enable a kill-switch or confirm-key env until the gates actually ship.
3. Read the threat model before wiring any "always allow" flag. `secrets.read_raw` stays deny, with no override, in the doctrine.

## How to verify

- `GET /api/heimdall/health` without a token returns 401
- `/heimdal-terminal` returns 200
- Permission routes listed in the doctrine (`/api/companion/permissions` and friends) should be absent or not claimed as live until the code lands

## Troubleshooting

- A 401 is fail-closed auth, not a downed watchdog
- Do not label a planned gate as catching an attack
