---
title: OffSec lab
slug: offsec
section: Surfaces
sectionOrder: 30
order: 70
status: PARTIAL
href: /offsec
summary: Authorized lab and engagement tooling. Nothing here is permission to test a system you do not own or have in writing.
---

## What it does

`/offsec` is the arsenal home: OSINT, iKy, person-recon, graph, toolkit, privacy, engagements, hardware/RF, phone, Android lab, threat field, deception, reverse engineering, Cerberus, and the WIP lab. These panels detect local tools with `which` and do not auto-run attacks.

## Status

**PARTIAL**. Routes and many tests exist. Live hardware, SDR, C2, and engagement work depend on tools and authorizations that are not bundled. Cerberus, honeypots, and C2 lab flags stay off until you enable them on purpose. iKy is a separate GPL-3.0 service (install-by-default in a Kairos note, RUNNABLE on a box, UNKNOWN on the G18).

Use this lab only on systems you own or have written authorization to test.

## Prerequisites

- Optional host tools: `nmap`, `adb`, `scrcpy`, `tcpdump`, `tshark`, `ffmpeg`, `bluetoothctl`, `candump`, SDR tools, radare2, Ghidra
- Optional iKy API (`IKY_API_URL`)
- Engagement scope recorded under `/offsec/engagements`

## Environment (names only)

`OFFSEC_ROOT`, `OFFSEC_EVIDENCE_KEY`, `OFFSEC_HONEYPOT`, `CERBERUS_DATA_DIR`, `C2_LAB_ENABLED`, `RECON_ACTIVE_ENABLED`, `DECEPTION_VT_SUBMIT_ENABLED`, `IKY_OSINT_ENABLED`, `IKY_API_URL`, `PERSON_RECON_ENABLED`, `ANDROID_SDK_ROOT`, `ANDROID_HOME`, `ANDROID_AVD_HOME`, `ANDROID_LAB_WORKSPACE`, `ADB_SHELL_ENABLED`, `RADARE2_BIN`, `GHIDRA_INSTALL_DIR`, `GHIDRA_HOME`, `REA_MCP_COMMAND`, `REA_MCP_URL`, `RE_DYNAMIC_ENABLED`, `RE_MAX_UPLOAD_MB`

## Setup

1. Install only the host tools you need; the hub will detect them.
2. Keep `C2_LAB_ENABLED`, `OFFSEC_HONEYPOT`, `RECON_ACTIVE_ENABLED`, and `ADB_SHELL_ENABLED` at their safe defaults until you have a reason and a scope.
3. Record scope and rules of engagement in `/offsec/engagements` before any active work.

## How to verify

- `/offsec` returns 200
- A missing binary is shown as missing, not as a simulated scan
- Evidence lands under the configured offsec / local-data directories (gitignored)

## Troubleshooting

- Android lab and ADB are host-side; the container may not see USB devices unless you planned for that
- iKy keys stay in iKy's own config, not in the hub chat
