# AURORA PORTABLE: the command hub on a USB stick

AURORA BLACK runs straight off a USB drive: its own Node runtime, its own Ollama with your abliterated models,
your hub data, and your keys encrypted on the stick. You don't need Docker, an install, admin rights, or any cloud.
Plug it in, double-click, and you have your hub and your own local AI. Cloud providers (xAI, OpenAI, Venice, Groq)
are optional and only used when their keys are in your encrypted env.

## Layout

```
AURORA/
  AURORA.cmd  AURORA.ps1      Windows launchers (double-click AURORA.cmd)
  aurora.sh                   Linux launcher (bash aurora.sh)
  make-env.sh  make-env.ps1   encrypt your .env.local onto the stick (you run these)
  README-FIRST.txt  AURORA_PORTABLE.md  manifest.json  SHA256SUMS
  launcher/   aurora-boot.mjs (the launcher), aurora-envcrypt.mjs, models.json (model catalog)
  app/        the hub: Next.js standalone server, static assets, runtime-read repo files
    app/data/ app/local-data/   the hub's own stores (operators, sessions, chats, memories...)
  runtime/    node-win-x64/  node-linux-x64/        official nodejs.org builds, SHA-256 checked
  ai/         ollama-win/  ollama-linux/  models/   official Ollama release builds, SHA-256 checked; models live here
  config/     aurora.json (ports, default model)  env.enc (your encrypted keys)
  data/       home/ tmp/ cache/ roots/ run/          HOME, TEMP, caches and *_ROOT dirs are redirected here
  logs/       hub.log  ollama.log  audit/
```

The hub resolves `data/` and `local-data/` relative to its working directory, so its stores sit in `app/data` and
`app/local-data`. A rebuild or update keeps both folders (see Update).

## Launch

| | Windows | Linux |
|---|---|---|
| start | double-click `AURORA.cmd` | `bash aurora.sh` |
| stop | close the window, Ctrl+C, or `AURORA.cmd stop` | Ctrl+C or `bash aurora.sh stop` |
| status | `AURORA.cmd status` | `bash aurora.sh status` |
| options | `AURORA.cmd start --port 3400 --no-browser` | same |

When you start it, the launcher:
1. Asks for your env.enc passphrase. If there's no env.enc yet, it asks for a new passphrase and generates
   distinct `HUB_API_TOKEN`, `HUB_MINT_TOKEN`, `HUB_APPROVER_TOKEN`, `COMMANDER_TOKEN_SECRET` and `AURORA_HUB_KEY`.
2. Starts the stick's Ollama on `127.0.0.1:11500`, or the next free port, with `OLLAMA_MODELS=AURORA/ai/models`.
3. Starts the hub on `127.0.0.1:3300`, or the next free port, with `SECURE_MODE=1` and `HUB_OPEN_LAB=0` forced. The browser opens
   `http://localhost:3300` because Next writes its login and 301 redirects with `localhost`, and one host keeps the session cookie on one origin.
4. On the first run with no operator account, opens a one-time owner enrollment link (expires in 2 h): pick a username and
   password, scan the TOTP QR, and confirm. On later runs it opens the login page.
5. Wipes `data/tmp` on exit.

Defaults live in `config/aurora.json`: `port`, `ollamaPort`, `model`.

## Your keys: encrypt env

Plaintext `.env.local` never goes on the stick. On your main machine (WSL), run this yourself:

```bash
bash /mnt/<drive>/AURORA/make-env.sh                   # reads ~/command-hub/.env.local
bash /mnt/<drive>/AURORA/make-env.sh /path/.env.local --force --exclude '^SOME_KEY$'
```

* `config/env.enc` is JSON: scrypt (N=2^17, r=8, p=1) → AES-256-GCM. It uses Node's built-in crypto, so the only binary involved is the checksum-verified Node runtime.
* These are dropped automatically: burned keys (`SHODAN_*`, `*SIGBOOT*`, `*BIOS*`, `*NVME*`) and host path settings (`*_DIR`, `*_ROOT`, `*_PATH`...
  that point at `/home/...`, `C:\...`). The stick sets its own paths. Only key names are printed, never values.
* Missing hub tokens are generated. The three scoped tokens must be distinct, or it refuses.
* At launch the passphrase is asked for (hidden), the env is decrypted into the launcher's memory, and it's passed to the hub and Ollama as process env.
  Nothing decrypted is written to disk.
* `AURORA.cmd token` copies `HUB_API_TOKEN` to the clipboard for the Settings field.
* `AURORA_ENV_PASSPHRASE` exists for automation and tests only. It's read once and removed from the environment.

## Local AI (no cloud)

Every hub AI reads its Ollama URL from env. The launcher points `OLLAMA_BASE_URL`, `LOCAL_LLM_BASE_URL` and `OLLAMA_HOST` at the stick's
Ollama, and sets `LOCAL_LLM_MODEL`, `OLLAMA_OPS_MODEL`, `BRAIN_OLLAMA_MODEL`, `HARMONIC_LOCAL_MODEL`, `KEPLER_OLLAMA_MODEL`,
`OLLAMA_MODEL` and `COMPANION_MODEL` to a model that is actually on the stick. If env.enc names a model the stick doesn't have, the stick's default model is used instead.
`/api/llm/chat` with `provider: "auto"` uses local Ollama first whenever it's up.

### Pick models for your stick

```
AURORA.cmd models                         list the catalog and what's on the stick
AURORA.cmd pull                           pull the default (huihui_ai/qwen3-abliterated:14b)
AURORA.cmd pull huihui_ai/qwen3-abliterated:4b huihui_ai/qwen2.5-coder-abliterate:7b
```

Exact download sizes (registry manifests, checked 2026-12-06). All chat models are abliterated:

| tag | GB | use |
|---|---|---|
| huihui_ai/qwen3-abliterated:0.6b | 0.40 | smoke test, tiny sticks |
| huihui_ai/qwen3-abliterated:1.7b | 1.11 | very small sticks |
| huihui_ai/llama3.2-abliterate:3b | 2.24 | small general chat |
| huihui_ai/qwen3-abliterated:4b | 2.50 | small all-rounder (thinking) |
| huihui_ai/qwen3-abliterated:4b-instruct-2507-q4_K_M | 2.50 | small, no thinking, faster |
| huihui_ai/qwen2.5-coder-abliterate:7b | 4.68 | dev AI builder on small GPUs |
| huihui_ai/qwen3-abliterated:8b | 5.03 | 8 GB GPUs |
| huihui_ai/qwen2.5-coder-abliterate:14b | 8.99 | dev AI builder (code) |
| huihui_ai/qwen3-abliterated:14b | 9.00 | hub default |
| huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M | 18.56 | fast coder, needs 16 GB VRAM + RAM |
| nomic-embed-text:latest | 0.27 | embeddings (memory/search) |

Stick sizing: the base folder without models is about 7 GB (both OSes; `--no-linux` saves about 2.7 GB). So the 14b default needs a
32 GB stick, and 14b plus the 7b coder plus embeddings fits on 32 GB with room for data. Use exFAT (Windows and Linux both read it, and there's no 4 GB file limit like FAT32).

## Build / update

On the build machine (WSL, repo checkout):

```bash
bash scripts/portable/build-portable.sh --out /mnt/c/Users/<you>/AURORA-portable-staging      # folder + zip + SHA256SUMS + manifest
bash scripts/portable/build-portable.sh --out ... --skip-build --no-zip                       # reassemble only
bash scripts/portable/build-portable.sh --out ... --default-model huihui_ai/qwen3-abliterated:8b
```

Windows wrapper: `scripts\portable\build-portable.ps1 -Out C:\Users\<you>\AURORA-portable-staging`.

* Node and Ollama versions are pinned (`NODE_VERSION`, `OLLAMA_VERSION` env to override). Every download is checked against the
  upstream `SHASUMS256.txt` / `sha256sum.txt` before use, and the verified hashes go into `manifest.json`.
* Only git-tracked files are copied into `app/`. The build refuses to finish if any `.env*` (except `.env.example`), `hub.key`,
  `*.pem`, ssh keys or `local-data/secrets` show up.
* `next.config.mjs` switches to `output: "standalone"` only when `AURORA_PORTABLE=1`. Docker and `next start` builds are unchanged.
* Linux Ollama symlinks are flattened (exFAT can't store symlinks): one real file is kept under the name the loader needs.
* Update a stick: rebuild with `--out` pointing at the stick's parent folder. `app/data`, `app/local-data`, `config/`, `data/`, `logs/`
  and `ai/models/` are kept, and everything else is replaced. Or copy a fresh `AURORA/` over the old one, except those folders.
* `AURORA.cmd verify` re-hashes every shipped file against `SHA256SUMS`.

## Security notes

* **Lost stick = rotate keys.** env.enc is only as strong as your passphrase (scrypt slows guessing, it doesn't stop it).
  Use a long passphrase. If the stick is lost, rotate every key that was in env.enc and revoke hub tokens.
* Hub data on the stick (operators, chats, memories, logs) isn't encrypted by the launcher. For a stick that leaves
  your hands, put the whole AURORA folder in a VeraCrypt container (portable mode) or use a hardware-encrypted drive.
* The hub binds 127.0.0.1 only, and Ollama does too. `SECURE_MODE=1` and `HUB_OPEN_LAB=0` are forced, and bridge policy stays fail-closed (deny).
* Decrypted secrets live in the launcher, hub and Ollama process memory while they run. Other programs running as the same user on
  the host can read process memory, so only run the stick on machines you trust.
* Host footprint: the browser profile you open the hub in, and Windows' own prefetch/jump lists. Node, Ollama, temp, caches and
  CUDA caches are redirected to the stick.
* Linux-only hub features (DIMM drive in /dev/shm, bash/python helper scripts, adb, docker sandbox) need those tools on the host.
  They degrade to a "not available" state on Windows and never fake output.

## Test results

See the "Test results" section appended by the build/test run below.
