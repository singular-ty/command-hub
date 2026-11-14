# SignalFrame — `/api/signalframe/*` security TODO (documented, NOT fixed)

Recorded 2026-11-14 (UTC) on `feature/signalframe-whispermesh-rebuild`. Scope: document only.
Nothing in this file has been implemented yet. Until these are closed, treat the team bus as a
**local development bus on a trusted host**, not a multi-user or internet-exposed service.

Files inspected: `app/api/signalframe/messages/route.ts`, `app/api/signalframe/bus/stream/route.ts`,
`app/api/signalframe/presence/route.ts` (presence not reviewed in depth), `lib/signalframe/team-bus.ts`,
`middleware.ts`, `lib/security/api-auth.ts`.

## Current state (DOCUMENTED)

| Area | `GET /api/signalframe/messages` | `POST /api/signalframe/messages` | `GET /api/signalframe/bus/stream` (SSE) |
|---|---|---|---|
| Authentication | **None** | **None** | **None** |
| Authorization (per channel) | None — any caller reads `team`/`whisper`/`system`/`all` | None — any caller writes any channel | None |
| Caller identity | n/a | `from` is **client-supplied** (default `operator`, truncated to 64 chars) — spoofable | n/a |
| Rate limiting | None | None | None (each connection polls every 1.2 s for up to 5 min) |
| Body size | n/a | `body` > 8000 chars rejected **after** `req.json()` has parsed the whole request — no request-size cap before parse | n/a |
| Schema validation | `channel` allowlisted; `limit` clamped 1–200 in team-bus (NaN → falls to default path, not explicitly rejected) | Ad-hoc: `channel` allowlisted (unknown → default), `body`/`message` aliases accepted, **unexpected fields ignored, not rejected** | `channel` allowlisted |
| Origin / CSRF | No Origin/Sec-Fetch-Site check. CSP `form-action 'self'` does not protect cross-site `fetch`/`text/plain` POSTs to a locally running hub | same | same |
| Retention | Last 500 messages kept (`MAX_MESSAGES`), no time-based expiry, no delete API | Store: `data/signalframe-team/messages.jsonl` (or `S3V3N_TEAM_BUS_DIR`), dir mode 0700 | — |
| At rest | Encrypted only when `lib/privacy/localCrypto` key is available; otherwise **plaintext** envelope | same | — |
| Logging | Bodies not logged (good). Not a security boundary on its own. | same | same |

Existing helper not yet applied here: `lib/security/api-auth.ts#requireHubAuth` (token via
`HUB_API_TOKEN` / `OPERATOR_API_TOKEN`; deny in `SECURE_MODE` without token). Used by other routes
(e.g. `app/api/adb/*`, `app/api/cctv/*`, `app/api/black-aurora/invites`).

## TODO (ordered)

1. **AuthN** — require `requireHubAuth(req, { surface: "signalframe.messages", requireInSecureMode: true })`
   on GET, POST and the SSE stream, or a local trusted principal (loopback-only bind + token).
   Same-origin browser UI must send the token (header) — design needed so the token is not
   embedded in client bundles.
2. **AuthZ** — per-channel write/read policy (`system` channel write = server only; `team` vs `whisper`
   readers). Server sets `from` from the authenticated principal; ignore client `from`.
3. **Rate limit** — per principal/IP for POST (e.g. token bucket), cap concurrent SSE streams per client.
4. **Body size** — reject on `Content-Length` > limit (e.g. 16 KiB) **before** `req.json()`; stream-read
   with a hard cap when the header is absent.
5. **Schema validation** — strict schema (zod or hand-rolled): `{ channel, body }` only; reject unknown
   fields with 400; reject non-numeric `limit` explicitly; normalize `createdAt` server-side (ISO-8601).
6. **Origin policy** — reject state-changing requests whose `Origin` / `Sec-Fetch-Site` is not same-origin
   (CSRF from any web page to a hub on localhost). Require `Content-Type: application/json`.
7. **Retention** — documented retention window (count **and** age), operator purge endpoint (authz'd),
   and refuse plaintext persistence when `SECURE_MODE=1` and no at-rest key.
8. **Tests** — unauthenticated GET/POST/SSE → 401 when token configured; oversize body → 413;
   unknown field → 400; cross-origin POST → 403.

Owner: Christian Wilford (s3v3n), Singular/ty Defense Solutions, LLC.
