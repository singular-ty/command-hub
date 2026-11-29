---
title: Deploy and sync
slug: kairos-deploy
section: Deploy
sectionOrder: 50
order: 10
status: PLANNED
summary: Kairos Forge deploy is not shipped. G18 sync and rollback scripts are IN PROGRESS and must not be run yet.
---

## Status

| Piece | Badge | Notes |
|---|---|---|
| Kairos Forge deploy / release-checkpoint engine | **PLANNED** | Truth Lens: no engine source in the hub tree. Squad registry already labeled this DESIGNED. |
| Everyday Docker compose deploy | **RUNNABLE** | `docker compose up -d --build` is the supported path. See [Install](/docs/install). |
| G18 `scripts/g18/` sync, rebuild, rollback | **IN PROGRESS** | Drafted on `feature/g18-sync`, not committed or tested. **Do not run them on the G18 yet.** |
| iKy install-with-hub | RUNNABLE on a box, **UNKNOWN** on the G18 | Separate GPL-3.0 process. |
| Firefox Command Hub kit | files delivered | Requires `toolkit.legacyUserProfileCustomizations.stylesheets=true`. Voice input is hidden in Firefox. |

## What the planned G18 helpers are supposed to do

When they land and are tested: `sync.sh` fast-forward only, refusing any remote but `singular-ty`, with a tarball fallback; `rebuild.sh` tags a backup image, runs tsc + vitest, health-checks `:3100`, and rolls back on failure; `deploy.sh` is the one command. Until that is committed and tested, use ordinary compose:

```bash
docker compose up -d --build --force-recreate hub
```

Hermes and the Windows Ollama daemon live **outside** Docker. Sync and rebuild must not touch them.

## Environment (names only)

`OLLAMA_BASE_URL`, `HUB_ALLOWED_ORIGINS`, `IKY_API_URL`, `IKY_SRC_DIR`

Do not overwrite or wipe `.env.local` during a deploy.

## Ports (lab layout, from the deploy note)

- Hub Docker: `127.0.0.1:3100` (native dev often `:3000`)
- Optional overflow: `:3101`
- Optional relay: `ws://127.0.0.1:8790/relay`
- Caller-bridge: `:8788`
- Ollama: `:11434`
- LM Studio: `:1234` (if you run it)
- Ghostlight vault: `:8765`

## How to verify

- After a compose deploy, `GET http://127.0.0.1:3100/` and `/docs` return 200
- Do not take a green check from untested `scripts/g18/` output

## Troubleshooting

- **403 origin_not_allowed** after a container start — set `HUB_ALLOWED_ORIGINS`
- Old worktrees may still mention `singularity-defense/command-hub`. That remote no longer exists; the home is `singular-ty/command-hub`
- Ask the operator before BIOS, BitLocker, reboots, or deleting files
