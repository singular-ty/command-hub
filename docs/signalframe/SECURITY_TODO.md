# SignalFrame — `/api/signalframe/*` security status

First recorded 2026-11-14 (UTC) as documentation only (`332e0aa`). **Implemented** in
"security: gate signalframe message bus" on `feature/signalframe-whispermesh-rebuild`.

## Route inventory

| Route | Methods | Callers | Auth BEFORE | Auth AFTER | Mutates | Max request | Persistence |
|---|---|---|---|---|---|---|---|
| `/api/signalframe/messages` | GET | `hooks/useSignalFrame.ts` (bootstrap probe), `components/signalframe/team-collab-panel.tsx`, `app/signalframe/presence/page.tsx` | none | shared guard (token / session / local-dev), cross-site refused, 120 burst · 2/s | no | query only; `limit` 1–200 integer, `channel` allowlisted (400 otherwise) | reads `data/signalframe-team/messages.jsonl` (`S3V3N_TEAM_BUS_DIR`) |
| `/api/signalframe/messages` | POST | `useSignalFrame.ts` (whisper relay), team-collab-panel, presence page, `lib/modules/dev-console.ts`, `lib/command-hub/dev-console-hub.ts` | none, client `from` = identity | shared guard + same-origin + `application/json` + 30 burst · 30/min; `system` channel server-only | **yes** | 16 KiB request (Content-Length pre-check + streaming cap); body ≤ 8000 chars | appends to team-bus jsonl (encrypted at rest when Privacy Fortress key present), last 500 kept |
| `/api/signalframe/bus/stream` (SSE) | GET | `lib/signalframe/whisper-bridge-client.ts` (EventSource) | none | shared guard (cookie session works with EventSource), max 4 concurrent per principal, 20 burst opens | no | query only; `since` must parse as ISO-8601 | polls team-bus jsonl |
| `/api/signalframe/presence` | GET | `app/signalframe/presence/page.tsx`, `companions/termux` | none | shared guard, 120 burst · 2/s | no | query only | reads `local-data/signalframe-presence/` (`S3V3N_PRESENCE_DIR`) |
| `/api/signalframe/presence` | POST | presence page (heartbeat / note), termux companion | none | shared guard + same-origin + JSON + 60 burst · 1/s; strict per-action schema; notes record server principal | **yes** | 8 KiB | writes `presence.json`, appends `engagement-notes.jsonl` |
| `/api/signalframe/session` (new) | GET / POST / DELETE | `components/signalframe/bus-mode-chip.tsx`, team-collab-panel sign-in | — | GET: secret-free status · POST: same-origin + JSON + 10/min per client, token compared in constant time · DELETE: clears cookie | sets cookie | 2 KiB | none (stateless HMAC-signed cookie, 12 h, key derived from hub token) |

## Bus modes (single shared layer: `lib/signalframe/api-guard.ts`)

- **AUTHENTICATED OPERATOR BUS** — `HUB_API_TOKEN` / `OPERATOR_API_TOKEN` / `HEIMDALL_API_KEY` set.
  Bearer token (CLI / companion) or HttpOnly `SameSite=Strict` session cookie (`Path=/api/signalframe`)
  minted by `POST /api/signalframe/session`. The token never ships in a client bundle.
- **LOCAL DEVELOPMENT BUS** — only with explicit `SIGNALFRAME_LOCAL_DEV_BUS=1`, no token, not `SECURE_MODE`.
  Loopback `Host` only; principal `local-dev` (unauthenticated) — labelled in every API status block and
  in the `/signalframe` header chip (amber).
- **BUS LOCKED** — default. No token and no explicit opt-in (or `SECURE_MODE` without a token) → 503.
  Localhost is never silently treated as authenticated.

## Controls now enforced

1. AuthN on GET, POST, SSE, presence. 2. Identity = server principal (`from`); `displayName` is cosmetic,
sanitized (control/bidi stripped, ≤ 64); legacy `from` in requests is accepted only as a display-name alias.
3. Channel policy: unknown channel → 400; `system` writable by server code only → 403.
4. Same-origin: `Sec-Fetch-Site: cross-site|same-site` or foreign/`null` `Origin` → 403 on every method;
session-cookie writes must carry an Origin/`Sec-Fetch-Site: same-origin` proof; mutating calls require
`application/json` (blocks simple-request CSRF). 5. Size caps before parse. 6. Strict schemas (unknown
fields → 400). 7. Token-bucket rate limits + SSE concurrency cap → 429 with `Retry-After`.
8. Structured errors `{ ok:false, error:<code>, detail, surface, bus }`; internal error text and server
paths are no longer echoed (`store` now reports `local-jsonl`, not a filesystem path). 9. No logging in
routes or guard (static test).

## Still open (stated, not hidden)

- **Single shared operator identity.** There is no per-user account system in the hub, so every
  token/session principal is `operator`. Multi-operator identity needs a real user store.
- **Rate-limit client key** uses `X-Forwarded-For` when present; behind no proxy that header is client-
  controlled, so limits are effectively per principal. Limits are in-memory (reset on restart, per process).
- **Local-dev Host check** defeats browser DNS-rebinding but not a LAN attacker forging `Host:` against a
  dev server bound to `0.0.0.0` (`npm run dev` binds `-H 0.0.0.0`). Use a token on any shared network.
- **Retention**: count-based (500) only; no age expiry or purge endpoint. Plaintext at rest when no
  Privacy Fortress key is configured.
- IDS event recording (`recordFailedApiAuth`) is not wired into this guard (it writes files on every
  call); auth failures are visible as structured 401/403 responses only.

Owner: Christian Wilford (s3v3n), Singular/ty Defense Solutions, LLC.
