# Local stack health

`GET /api/health` probes the services that make up the local AI stack and reports what it actually reached. An unreachable service is `offline`. The handler does not fill in `online` when a probe fails.

The companion header (`/companion`, and the Companion Assistant header) polls this endpoint every 15 seconds and shows the overall status plus the last-checked time. Until the first response it shows `checking`, which is not a status from the probe.

Credit: Christian Wilford (s3v3n), Singular/ty Defense Solutions, LLC.

## What is probed

| Service | Where it lives in this repo | Default probe |
|---|---|---|
| Ollama | Host process. Not a compose service. App code uses `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`) for inference. The health probe uses its own default so a hub **container** can reach the host daemon. | `GET http://host.docker.internal:11434/api/tags` |
| Hub | Compose service `hub`. Published `127.0.0.1:3100:3100`. `PORT=3100`. | TCP connect to `127.0.0.1:3100` |
| Companion chat API | Same hub process. `GET /api/companion/assistant` (`app/api/companion/assistant/route.ts`). There is no separate chat server. | `GET http://127.0.0.1:3100/api/companion/assistant` |
| Whisper speech-to-text | faster-whisper sidecar `scripts/phone-suite/stt_server.py`. Not a compose service. `PHONE_STT_URL` default `http://172.18.0.1:9310`, `GET /health`. | `GET http://172.18.0.1:9310/health` |

`WHISPER_LOCAL_URL` is a different, optional voice-bus seat (`lib/voice/status.ts`). This probe does not use it unless you point `STACK_HEALTH_WHISPER_URL` at that URL.

The Termux companion (`companions/termux`, port 8788) is a phone client of the hub. It is not the chat API probed here.

On a host that is not inside Docker, `host.docker.internal` often does not resolve and `172.18.0.1` is only the compose bridge. Set:

```
STACK_HEALTH_OLLAMA_HOST=127.0.0.1
STACK_HEALTH_WHISPER_URL=http://127.0.0.1:9310/health
```

`next dev` listens on port 3000 unless you pass `-p`. Point `STACK_HEALTH_HUB_PORT` at the port you actually started, or the hub line will be `offline` while the page still loads.

## Status rules

Latency budget `STACK_HEALTH_DEGRADED_MS` (default **1500**). Probe timeout `STACK_HEALTH_TIMEOUT_MS` (default **2000**). A call that exceeds the timeout is `offline`, not `degraded`, so keep the timeout above the latency budget if you want slow-but-alive to show up as degraded.

| Status | Meaning |
|---|---|
| `online` | TCP accept, or HTTP 2xx, within the latency budget, and not a partial failure. A fast HTTP 401 or 403 is `online`: the process answered and enforced auth. |
| `degraded` | Reachable but slow (latency ≥ budget), or partially failing: HTTP 5xx, any other HTTP 3xx/4xx, Ollama `/api/tags` with an empty or unreadable model list, Whisper `/health` that is not JSON or returns `{"ok": false}`. |
| `offline` | Connection error or timeout. No response at all. |

Overall:

- `online` — all four services are `online`
- `offline` — the hub port is `offline`, or every service is `offline`
- `degraded` — anything else (a slow service, or a dependency down while the hub port is up)

The HTTP status of `GET /api/health` is 200 when a report was produced, including when `overall` is `offline`. Docker uses that 200 as container liveness. The stack status is the JSON `overall` field. 500 is only returned when the collector itself throws.

The route is public (`@public-route`) so the companion page and the container healthcheck can read it without a bearer token. The hub is published on loopback. The body has status, latency, target URL, and a short detail. It does not include tokens or transcripts. When `HUB_API_TOKEN` (or `OPERATOR_API_TOKEN` / `HEIMDALL_API_KEY`) is set, the server-side companion probe sends it so the chat route can answer 200 instead of recording a failed login. `PHONE_STT_TOKEN` is sent to the Whisper sidecar the same way. Neither value is written into the report.

## Environment

| Variable | Default |
|---|---|
| `STACK_HEALTH_OLLAMA_HOST` | `host.docker.internal` |
| `STACK_HEALTH_OLLAMA_PORT` | `11434` |
| `STACK_HEALTH_OLLAMA_URL` | unset; wins over host/port. `/api/tags` is appended if missing |
| `STACK_HEALTH_HUB_HOST` | `127.0.0.1` |
| `STACK_HEALTH_HUB_PORT` | `PORT`, else `3100` |
| `STACK_HEALTH_COMPANION_PATH` | `/api/companion/assistant` |
| `STACK_HEALTH_COMPANION_URL` | unset; wins over host/port/path |
| `STACK_HEALTH_WHISPER_URL` | unset; else `PHONE_STT_URL` + `/health`, else `http://172.18.0.1:9310/health` |
| `STACK_HEALTH_DEGRADED_MS` | `1500` |
| `STACK_HEALTH_TIMEOUT_MS` | `2000` |

Compose sets the Ollama host to `host.docker.internal` and adds `extra_hosts: host.docker.internal:host-gateway` so Linux Docker resolves it.

## Container restart

`docker-compose.yml` service `hub`:

```yaml
restart: on-failure:5
```

This restarts the hub when the process exits non-zero.

- **Attempt cap: 5.** After five failed starts the container stays stopped until an operator runs `docker start` or `docker compose up`.
- **Delay cap: 1 minute.** The Docker daemon waits 100ms before the first retry and doubles that wait each time (100ms, 200ms, 400ms, …) up to a maximum delay of one minute.
- A container that stays up for at least 10 seconds resets the attempt counter (Docker's rule).
- The healthcheck does not by itself restart the container. It only marks the container unhealthy. A crash (the process leaving) is what `on-failure` restarts.

The image `HEALTHCHECK` calls `GET http://127.0.0.1:3100/api/health` every 30s, timeout 10s, 3 retries, 40s start period.

The systemd user unit (`deploy/systemd/command-hub.service`) is separate. It uses `Restart=on-failure` with a fixed `RestartSec=5` and does not apply this attempt cap.

## Cursor weekly quota (manual)

There is no Cursor API client in this repo, so the hub cannot read the weekly cloud-agent quota.

Set one of these yourself when that quota is used up:

- `CLOUD_QUOTA_EXHAUSTED=1` (also `true` or `yes`)
- `CURSOR_WEEKLY_QUOTA=0`

`scheduleJob` in `lib/mesh/scheduler.ts` checks the flag before it locks a seat. Paid cloud tiers are skipped and not queued:

- Modal (`credits`)
- RunPod (`payg`)
- Vast.ai (`spot`)

The job status is `skipped-quota`. Free-ish seats (Kaggle, Colab, Hugging Face ZeroGPU, Paperspace, Lightning) are not blocked by this flag. A positive `CURSOR_WEEKLY_QUOTA`, a non-numeric value, or leaving both unset does not skip. Clear the flag yourself when the quota resets. This does not replace the RunPod spend gate on interactive chat or pod create.
