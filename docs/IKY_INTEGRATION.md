# iKy OSINT integration

Hub integration by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
iKy © Kennedy Bro (kennbroorg) and contributors: https://github.com/kennbroorg/iKy (GPL-3.0).

## License and how we comply

- iKy is licensed **GPL-3.0**. The hub is Apache-2.0.
- So the hub does **not** copy any iKy source, frontend code, or image assets into this repo.
- iKy runs as its **own separate process** (FastAPI + Celery + Redis). The hub reaches it only over its HTTP API, through a server-side proxy.
- iKy's result views (radial module graph, profile, timeline, GitHub contribution calendar) are **reimplemented from scratch** in the hub's Ghostlight HUD style, with credit in the page footer and in the component header.
- iKy's copyright and license stay with iKy's own checkout. Anyone who redistributes iKy itself must follow GPL-3.0.

## Architecture

```
browser /offsec/iky ──Bearer HUB_API_TOKEN──▶ /api/offsec/iky (Next route)
                                                │ requireHubAuth(requireInSecureMode) — no open-lab bypass
                                                │ enforceLadder (stage 1/2/3) + hash-chained audit
                                                ▼
                                     lib/offsec/iky/client.ts ──HTTP──▶ iKy backend (IKY_API_URL, loopback/LAN only)
                                                ▼
                                     lib/offsec/iky/normalize.ts ──▶ components/offsec/iky-views.tsx
```

- `GET /api/offsec/iky?op=status` returns whether iKy is up, its `/tasklist`, and the **names** of filled iKy key fields. Key values are never returned.
- `POST /api/offsec/iky {module, selector, scopeId, attestation, operator}` passes the legal ladder, then dispatches to iKy with `dev_mode:false`. iKy otherwise defaults to `dev_mode:true`, which can answer from local golden files, so the hub always turns it off.
- `GET ?op=state&task=&module=` and `GET ?op=result&task=` poll the task. Python tracebacks are stripped from results because they carry server paths.
- When iKy is down, the page shows **"iKy not running"** with start steps. No results are shown.

## Legal ladder (required for every run)

1. Stage 1: `IKY_OSINT_ENABLED=1` on the hub host.
2. Stage 2: an active, in-window engagement scope (`/api/offsec/scope`) whose `authorizedTargets` lists the exact selector.
3. Stage 3: the attestation `authorized under scope <id>`.

Every attempt, allowed or blocked, is written to the scope audit (`local-data/scope-audit/audit.jsonl`, sha256 chain).

## Running iKy on the operator box

- Script: `/workspace/tools/iky-start.sh`. It runs Redis on 127.0.0.1:56379, the Celery worker, and uvicorn on 127.0.0.1:5000.
- Checkout: `/workspace/tools/iky`, upstream commit `f223ad5114eb05c821531ba34042e23d941db735`, venv `.venv-iky` (Python 3.12).
- Elsewhere, follow iKy's README: `just build && just up` (Docker), or the native recipe.

## Module status measured on this box (2026-11-21, dummy selectors `testuser12345` / `testuser12345@example.com`, plus the operator's own GitHub `s3v3nlabs`)

| Works with no key (real data or a real "not found") | Needs operator keys or cookies | Broken upstream at f223ad5 |
| --- | --- | --- |
| github, socialscan, holehe, hudsonrock, search (engines may rate-limit), mastodon, keybase, reddit, venmo, leaks, darkweb (full results need tor) | youtube (`youtube_key`), spotify (`spotify_client_id/secret`), twitch (`twitch_client_id/secret`), emailrep (`emailrep_key`), peopledatalabs (`peopledatalabs_key`), leaklookup (`leaklookup_key`), twitter / linkedin / tiktok (session cookies), instagram (`instagram_user/pass`) | gitlab, sherlock, usersearch, instagram: the task rejects the `dev_mode` kwarg (TypeError). skype, tinder, fullcontact: the task is not registered in the Celery worker |

Keys and cookies are entered in iKy's own key store (`backend/factories/apikeys.json`, git-ignored upstream), never in the hub.

Upstream data-quality note: iKy's github module sometimes reports `!DOCTYPE html` as the commit email. That happens when GitHub answers the `.patch` fetch with an HTML page. The hub shows exactly what iKy returned.

## Install by default with the hub (2026-11-29)

iKy now installs and launches **with** Command Hub unless you opt out. It is still a separate GPL-3.0
process built from iKy's own checkout. None of its source is in this repo.

| Piece | File | What it does |
| --- | --- | --- |
| Installer | `scripts/iky/install-iky.sh [--docker\|--native] [--dir D] [--check]` | Clones `kennbroorg/iKy` to `$IKY_SRC_DIR` (default `~/.local/share/command-hub/iky`, outside the repo; an in-repo `--dir` is refused), checks out the pinned commit `f223ad5114eb05c821531ba34042e23d941db735` and refuses to continue if HEAD differs. Creates `backend/factories/apikeys.json` from iKy's own `apikeys_default.json` (0600). `--native` also builds a Python 3.12 venv. |
| Compose overlay | `docker-compose.iky.yml` | Adds `iky-backend` (iKy's own `install/docker/backend/Dockerfile`: uvicorn and a Celery worker under supervisord) and `iky-redis` (`redis:7-alpine`, pinned by digest). Optional `iky-tor` is behind `--profile iky-tor`. Ports are loopback only: **127.0.0.1:5000** (API) and **127.0.0.1:56379** (Redis). It sets the hub container's `IKY_API_URL=http://iky-backend:5000`, and the base `docker-compose.yml` is untouched. |
| Docker launcher | `scripts/hub-up.sh [--no-iky] [--no-build] [--tor] [--check]` | Installs iKy if it is missing, then runs `docker compose -f docker-compose.yml -f docker-compose.iky.yml up -d --build`. `--no-iky` (or `HUB_WITH_IKY=0`) brings up the base hub only. |
| Native launcher | `scripts/hub-start.sh` (`--no-iky` added) | Before `next start`, runs `scripts/iky/iky-native.sh start` when the native venv exists. If iKy is missing or fails, the hub still starts. Defaults `IKY_API_URL=http://127.0.0.1:5000`. |
| Native runner | `scripts/iky/iky-native.sh start\|stop\|status` | Runs Redis on 127.0.0.1:56379, the Celery worker, and uvicorn on 127.0.0.1:5000. Pids and logs go in `local-data/iky/`. |

Running iKy does **not** enable lookups. Dispatch still needs the hub token plus the full legal ladder
(`IKY_OSINT_ENABLED=1`, an active scope that lists the selector, and the attestation). The launchers never
write `.env.local` and never change `OLLAMA_*`.

The hub proxy also accepts the container hostnames `iky-backend` and `host.docker.internal`. You can add
more single-label names with `IKY_API_HOST_ALLOW`. Public hosts are still refused.

### G18 (WSL Ubuntu-24.04 + Docker Desktop)

```bash
cd /home/s3v3n/command-hub
git fetch origin && git checkout feature/iky-default-install   # once merged: main
scripts/hub-up.sh --check          # plan only
scripts/hub-up.sh                  # hub + iKy (+ --tor for the darkweb module)
# opt out: scripts/hub-up.sh --no-iky
# keys (optional): edit ~/.local/share/command-hub/iky/backend/factories/apikeys.json, then
#   docker compose -f docker-compose.yml -f docker-compose.iky.yml restart iky-backend
curl -s -H "Authorization: Bearer $(grep ^HUB_API_TOKEN= .env.local | cut -d= -f2-)" \
  'http://127.0.0.1:3100/api/offsec/iky?op=status' | jq '.iky.running, .install.mode'
```

### Known Docker issue: browser POSTs refused (all hub pages, not only iKy)

The hub container starts with `next start -H 0.0.0.0`, so the CSRF gate sees the hub's own origin as
`http://0.0.0.0:3100`. A browser at `http://127.0.0.1:3100` sends `Origin: http://127.0.0.1:3100`,
which the gate rejects with `cross_site_request_refused / origin_not_allowed`. In practice the
**run iKy** button gets a 403. This was measured on the box on 2026-11-29 (e2e run 1). Fix on the host,
without touching anything else in `.env.local`:

```bash
echo 'HUB_ALLOWED_ORIGINS=http://127.0.0.1:3100,http://localhost:3100' >> .env.local
docker compose -f docker-compose.yml -f docker-compose.iky.yml up -d hub   # recreate so env_file is re-read
```

A code fix (treat the 127.0.0.1/localhost origin on the same port as self when bound to 0.0.0.0)
belongs in `lib/security/csrf.ts`. That file is in the pinned security core, so it is left for a
security review rather than folded into this change.

### UI

`/offsec/iky` now has three new pieces (`components/offsec/iky-console.tsx`):

- A backend panel with separate states: *checking*, *hub token needed*, *not configured* (bad `IKY_API_URL`), *not running* (with the start and check commands for the detected install mode), and *running*.
- A legal-ladder strip showing which stages the current form satisfies. The server re-checks every dispatch.
- A module board listing every catalog module, whether this iKy's `/tasklist` serves it, which iKy key fields are filled (names only), and which modules were measured broken upstream at the pinned commit.
