---
title: SignalFrame and WhisperMesh
slug: signalframe
section: Surfaces
sectionOrder: 30
order: 80
status: PARTIAL
href: /signalframe
summary: Operator workspace, event transport, and optional relay. Some historical consciousness-bridge constants are not live telemetry.
---

## What it does

`/signalframe` is the operator workspace / window manager. WhisperMesh and the team bus are the event-transport layer (`/mesh`, related APIs). Presence and compute sub-routes live under `/signalframe/presence` and `/signalframe/compute`. An optional relay can listen on a local WebSocket (Kairos notes mention `ws://127.0.0.1:8790/relay`; the caller-bridge is a separate `:8788` path).

## Status

**PARTIAL**. The pages and libraries exist; WhisperMesh / team-bus have tests in this repo. The module map has historically flagged `lib/signalframe/consciousness-bridge.ts` for a constant "coherence" value — do not treat that number as live telemetry. Relay and mesh peers are optional and stay unavailable until configured.

## Prerequisites

- Hub process running
- Optional relay daemon (`npm run relay:daemon`)
- Optional peer list / encryption key if you actually mesh two nodes

## Environment (names only)

`SIGNALFRAME_LOCAL_DEV_BUS`, `SIGNALFRAME_RELAY_URL`, `SIGNALFRAME_RELAY_HOST`, `SIGNALFRAME_RELAY_PORT`, `SIGNALFRAME_RELAY_ALLOWED_ORIGINS`, `NEXT_PUBLIC_SIGNALFRAME_RELAY`, `NEXT_PUBLIC_SIGNALFRAME_DEV_CONSOLE`, `WHISPER_MESH_ENCRYPTION_KEY`, `WHISPER_MESH_NODES`, `WHISPER_MESH_PORT`, `S3V3N_PRESENCE_DIR`, `S3V3N_HIVE_DIR`, `S3V3N_HIVE_PEERS`, `S3V3N_HIVE_SECRET`, `S3V3N_MESH_DIR`, `S3V3N_TEAM_BUS_DIR`

## Setup

1. Open `/signalframe` for the workspace.
2. Only set mesh keys if you intend to connect peers. Generate them privately; never commit them.
3. Keep relay origins on loopback unless you have a reason and TLS.

## How to verify

- `/signalframe` and `/mesh` return 200
- If no relay is running, the UI should show disconnected — not a fake peer list

## Troubleshooting

- A missing `WHISPER_MESH_ENCRYPTION_KEY` should disable encrypted mesh, not invent a key
- Presence directories are local-first under gitignored paths
