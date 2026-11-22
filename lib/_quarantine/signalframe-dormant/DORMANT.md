# DORMANT — archived SignalFrame v0 helpers

Status: **DORMANT · ARCHIVAL / RECONSTRUCTED** (recovered v0 material). Not built, not typechecked
(`lib/_quarantine` is in `tsconfig.json` exclude), not imported by any route.

| File | Original path | Why archived |
|---|---|---|
| `signalframe-markdown.ts` | `lib/signalframe-markdown.ts` | No consumer found. Builds HTML with regex and **no input escaping**; malformed link regex. Unsafe for any HTML sink. |
| *(bridge)* | `lib/signalframe-bridge.ts` | Quarantined on main at `legacy/quarantine/lib/signalframe-bridge.ts` (contains simulated `Echo:` AI reply with `Math.random` processing time). Do not re-import. |

Do not re-import either file. If bridge behaviour is needed, use
`lib/signalframe/whisper-bridge-client.ts` (real BroadcastChannel + SSE). If markdown rendering
is needed, use React text children (live path) or `react-markdown` (no raw HTML, link-protocol allowlist).

Archived 2026-11-14 for Christian Wilford (s3v3n), Singular/ty Defense Solutions, LLC.
Rebase note 2026-11-22: bridge copy not duplicated under `lib/_quarantine` — single quarantine copy lives under `legacy/quarantine/` so the fake-randoms guard stays honest.
