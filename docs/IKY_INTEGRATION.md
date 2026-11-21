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
