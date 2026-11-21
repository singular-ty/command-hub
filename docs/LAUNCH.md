# Launching the Command Hub

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Start the hub with `scripts/hub-start.sh`, not bare `next start`. The launcher exists so the hub can't come up half-configured: no token, a model that isn't installed, or GlyphSnap with no engines path.

## Quick start

```bash
npm ci
npm run build
npm run start:secure        # = bash scripts/hub-start.sh --secure   (default mode)
# or, on a private lab box only:
npm run start:lab           # = bash scripts/hub-start.sh --open-lab
npm run hub:check           # validate and print the resolved config, don't start
```

Flags: `--port N` (default `$PORT` or 3000), `--host H` (default `127.0.0.1`), `--build` (run `next build` if `.next/BUILD_ID` is missing), `--check`.

## What the launcher does

1. **Reads `.env.local`** with a plain `KEY=VALUE` parser. It never `eval`s the file, and values already in the process environment win.
2. **Secrets:** it loads `HUB_API_TOKEN` from `local-data/secrets/hub-api-token` and `COMMANDER_TOKEN_SECRET` from `local-data/secrets/commander-token-secret`. Set `HUB_LOCAL_DATA_DIR` to move them.
   - If a file is missing, it generates 32 random bytes (hex) with Node's CSPRNG. The directory is created 0700 and the file 0600.
   - It **refuses to start** (exit 3) if a file is not owned by you, has a mode other than 600/400, is shorter than 32 characters, or contains a placeholder.
   - It also refuses if `HUB_API_TOKEN` / `COMMANDER_TOKEN_SECRET` is set in the environment or `.env.local` with a *different* value. One source of truth.
   - Secret values are never printed; only their length and path.
3. **Mode:**
   - `--secure` (default): `SECURE_MODE=1`, `HUB_OPEN_LAB` unset.
   - `--open-lab`: `SECURE_MODE=0`, `HUB_OPEN_LAB=1`, and **loopback only**. A non-loopback `--host` is refused (exit 4).
   - The hub token is generated and enforced in *both* modes. `lib/security/api-auth.ts` always requires a configured token, so open lab only relaxes the `SECURE_MODE`-gated behaviours (companion store, CCTV transcode, privileged surfaces' fail-closed path).
4. **Local model:** if `OLLAMA_OPS_MODEL` is unset, it asks `$OLLAMA_BASE_URL/api/tags` (default `http://127.0.0.1:11434`).
   - It uses `llama3.2*` if pulled, else the first pulled chat model. Embedding and vision models are skipped.
   - If Ollama is unreachable, the variable stays unset and AI Ops shows unavailable. It never names a model that isn't installed.
   - `BRAIN_OLLAMA_MODEL` defaults to the same model.
5. **SYMTRAIN / GlyphSnap:** it sets `SYMTRAIN_ENGINES_DIR` only when a checkout containing `symtrain/python/train_real.py` actually exists, at `../singular-ty-engines`, `../symtrain-real`, `/workspace/symtrain-real`, or `/workspace/singular-ty-engines`.
   - `SYMTRAIN_PYTHON` is set from `<engines>/.venv`, `../symtrain-venv`, or `/workspace/symtrain-venv` when that interpreter exists.
   - `GLYPHSNAP_DATA_DIR` defaults to `local-data/glyphsnap`.
6. **iKy:** `IKY_OSINT_ENABLED` defaults to `0`. Turn it on explicitly.
7. Prints the resolved config, without secrets, to stderr. With `--check` it exits 0 here.
8. Requires a production build. Without `.next/BUILD_ID` it refuses (exit 5) unless `--build` is passed. Then it `exec`s `next start -H <host> -p <port>`.

Exit codes: `0` ok · `2` usage · `3` token/secret problem · `4` unsafe host for open lab · `5` no production build.

## Using the token

```bash
TOKEN="$(cat local-data/secrets/hub-api-token)"
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:3000/api/live/messages   # a token-protected read
```

In the browser, paste it into the hub's token field. Pages keep it in memory only.

## Running as a service

`deploy/systemd/command-hub.service` is a systemd **user** unit (secure mode, loopback, `UMask=0077`). Refusal exit codes are in `RestartPreventExitStatus`, so a misconfiguration does not hot-loop. Copy it to `~/.config/systemd/user/`, set `WorkingDirectory`, then run `systemctl --user enable --now command-hub`.

## Tests

- `tests/hub-start-script.test.ts` runs the real script against throwaway data dirs and a real local `/api/tags` server. It covers: generation and permissions, no secret printing, stable tokens, refusals (permissions / short / placeholder / conflicting env / unwritable path / no build / bad flag), the open-lab loopback rule, model pick and fallback, and `.env.local` without eval.
- `tests/env-example-coverage.test.ts` fails if hub code reads an env var that `.env.example` doesn't document.
