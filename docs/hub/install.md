---
title: Install (Windows / WSL + Docker)
slug: install
section: Getting Started
sectionOrder: 10
order: 20
status: RUNNABLE
summary: First-run install of Command Hub on Windows with WSL Ubuntu and Docker Compose, including .env.local.
---

## What it does

Walks a new operator through cloning the private hub repo, creating `.env.local`, and starting the hub so `http://127.0.0.1:3100` answers.

## Prerequisites

- Windows 11 (or 10) with **WSL 2** and **Ubuntu 24.04**
- **Docker Desktop** (or Docker Engine in WSL) with Compose v2
- **Node.js 20+** (22 LTS recommended) only if you also run the native dev server
- Access to the private repo `singular-ty/command-hub`

Optional on the Windows host: **Ollama** (native Windows app) and **Hermes Agent**. Both run **outside** Docker. A compose rebuild does not start, stop, or upgrade them.

## First run (Docker, recommended)

In WSL:

```bash
git clone https://github.com/singular-ty/command-hub.git
cd command-hub
cp .env.example .env.local
# Edit .env.local. Fill only the names you need. Never commit this file.
docker compose up -d --build
```

Then open [http://127.0.0.1:3100](http://127.0.0.1:3100) and this documentation at [http://127.0.0.1:3100/docs](http://127.0.0.1:3100/docs).

The compose file binds **loopback only**: `127.0.0.1:3100`. Do not publish the hub on `0.0.0.0` without `SECURE_MODE=1`, a strong `HUB_API_TOKEN`, and TLS in front.

On the operator G18 the checkout lives at `/home/s3v3n/command-hub` in Ubuntu-24.04. The compose project name is `command-hub`, image `command-hub:latest`.

## Native dev (optional)

```bash
cp .env.example .env.local
npm install
npm run dev          # http://127.0.0.1:3000
# production-style:
npm run build
npm run start:lab    # or npm run start:secure
```

Prefer `scripts/hub-start.sh` (`npm run start:secure` / `npm run start:lab`) over a bare `next start` so launch tokens are generated under gitignored `local-data/secrets/`. See `docs/LAUNCH.md` in the repo.

## Environment

Copy `.env.example` to `.env.local`. Names are listed on [Environment variables](/docs/environment). Values never go in git or in chat.

In Docker today, set `HUB_ALLOWED_ORIGINS` (for example the origin you type in the browser) or browser POSTs can fail with `403 origin_not_allowed`. That is a known gap in `lib/security/csrf.ts`, not a bad token.

## How to verify

- `docker compose ps` shows `command-hub` healthy
- `GET http://127.0.0.1:3100/` returns 200
- `GET http://127.0.0.1:3100/docs` returns 200 and renders this documentation
- Unauthenticated privileged APIs should fail closed (typically **401**), not dump data

## Troubleshooting

- **Nothing on :3100** — confirm the command ran in WSL, Docker is running, and the port bind is `127.0.0.1:3100` (Windows localhost should still reach it).
- **403 origin_not_allowed** — set `HUB_ALLOWED_ORIGINS` in `.env.local` and recreate the container.
- **Build fails on type errors** — `npm run build` is required to stay at 0 type errors. Do not ship a bypass.
- **Do not run** the G18 `scripts/g18/` sync/rebuild helpers yet. They are **IN PROGRESS**, uncommitted/untested on `feature/g18-sync`. See [Deploy and sync](/docs/kairos-deploy).

## Status

The Docker and native install paths exist in this tree (`Dockerfile`, `docker-compose.yml`, `INSTALL.md`, `docs/DEPLOY_DOCKER.md`). The hub has been observed serving on `127.0.0.1:3100` on the G18.
