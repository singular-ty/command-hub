# DORMANT — archived SignalFrame v0 helpers

Status: **DORMANT · ARCHIVAL / RECONSTRUCTED** (recovered v0 material). Not built, not typechecked
(`lib/_quarantine` is in `tsconfig.json` exclude), not imported by any route.

| File | Original path | Why archived |
|---|---|---|
| `signalframe-bridge.ts` | `lib/signalframe-bridge.ts` | No consumer found (see `docs/signalframe/REACHABILITY.md`). Contains a simulated `Echo:` AI reply with random processing time and an unverified `connected` status — must not reach the live UI. |
| `signalframe-markdown.ts` | `lib/signalframe-markdown.ts` | No consumer found. Builds HTML with regex and **no input escaping**; malformed link regex. Unsafe for any HTML sink. |

Do not re-import either file. If bridge behaviour is needed, use
`lib/signalframe/whisper-bridge-client.ts` (real BroadcastChannel + SSE). If markdown rendering
is needed, use `react-markdown` (no raw HTML, link-protocol allowlist).

Archived 2026-11-14 for Christian Wilford (s3v3n), Singular/ty Defense Solutions, LLC.
