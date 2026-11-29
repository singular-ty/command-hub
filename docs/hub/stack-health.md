---
title: Stack Health
slug: stack-health
section: Local AI
sectionOrder: 20
order: 30
status: PARTIAL
summary: Unmerged GET /api/health probes for Ollama, the hub, companion chat, and Whisper. Pending on the G18.
---

## Status: PARTIAL / pending (PR unmerged)

Ohm Sentinel's [PR #3](https://github.com/singular-ty/command-hub/pull/3) (`cursor/stack-health-monitor-7033`, docs in `docs/STACK_HEALTH.md`, head `5611a0f`) adds `GET /api/health`. It is **not merged**.

On the running G18 image, NEX observed `GET /health` and `GET /api/health` returning **404** (2026-11-29, America/Los_Angeles). Do not treat Stack Health as live on that image.

The PR passed typecheck, tests, and `npm run build` in a VM. Ollama, Whisper, and the Docker `restart: on-failure:5` policy were **not tested on the G18**. Docker itself was not installed in the PR's VM, so the restart policy was not executed against a live container.

## What it will do (from the PR docs)

`GET /api/health` probes the local AI stack and reports `online`, `degraded`, or `offline` per service, with latency and a last-checked time. The companion header would poll it every 15 seconds. The route is public (`@public-route`) so a healthcheck can read it without a bearer token. The body is not supposed to include tokens or transcripts.

| Service | Default probe |
|---|---|
| Ollama | `GET http://host.docker.internal:11434/api/tags` (host process, not a compose service) |
| Hub | TCP connect to `127.0.0.1:3100` |
| Companion chat API | `GET http://127.0.0.1:3100/api/companion/assistant` |
| Whisper speech-to-text | `GET` `{PHONE_STT_URL}/health`, default `http://172.18.0.1:9310/health` |

`WHISPER_LOCAL_URL` is a different optional voice-bus seat. This probe does not use it unless `STACK_HEALTH_WHISPER_URL` points there.

Classification (from the PR): latency budget `STACK_HEALTH_DEGRADED_MS` (default 1500). Timeout `STACK_HEALTH_TIMEOUT_MS` (default 2000). A timeout is `offline`, not `degraded`. A fast HTTP 401/403 is `online` (the process answered and enforced auth). HTTP 200 on `/api/health` means a report was produced, even if `overall` is `offline`.

On a host that is not inside Docker, set `STACK_HEALTH_OLLAMA_HOST=127.0.0.1` and `STACK_HEALTH_WHISPER_URL=http://127.0.0.1:9310/health`.

## Environment (names only)

These names come from PR #3. They are **not** in this checkout's `.env.example` until that PR merges:

`STACK_HEALTH_DEGRADED_MS`, `STACK_HEALTH_TIMEOUT_MS`, `STACK_HEALTH_OLLAMA_HOST`, `STACK_HEALTH_OLLAMA_PORT`, `STACK_HEALTH_OLLAMA_URL`, `STACK_HEALTH_HUB_HOST`, `STACK_HEALTH_HUB_PORT`, `STACK_HEALTH_COMPANION_PATH`, `STACK_HEALTH_COMPANION_URL`, `STACK_HEALTH_WHISPER_URL`, `PHONE_STT_URL`, `PHONE_STT_TOKEN`, `CLOUD_QUOTA_EXHAUSTED`, `CURSOR_WEEKLY_QUOTA`

`CLOUD_QUOTA_EXHAUSTED` or `CURSOR_WEEKLY_QUOTA=0` is a **manual** flag. This repo has no Cursor API client. When set, paid mesh seats (Modal, RunPod, Vast.ai) are skipped; free-ish seats are not blocked by that flag.

## Container restart (in the PR, untested on G18)

The PR changes the hub service to `restart: on-failure:5` (five failed starts, Docker backoff capped at one minute). The image healthcheck would call `/api/health`. A healthcheck marking the container unhealthy does **not** by itself restart it; `on-failure` reacts to a non-zero process exit. This policy has **not** been executed on the G18.

## How to verify (once merged and deployed)

- `GET http://127.0.0.1:3100/api/health` returns 200 with JSON `overall` and per-service statuses
- Until then, a 404 means the PR is not in the running image

## Troubleshooting

- **404 on /api/health** — expected on images that predate the merge. Not an Ollama failure.
- **Ollama offline from a container** — the daemon is on the Windows host; use `host.docker.internal` or `STACK_HEALTH_OLLAMA_HOST`.
- **Whisper offline** — the faster-whisper sidecar is not a compose service and is not part of the current voice **PLANNED** stack until it is installed.
