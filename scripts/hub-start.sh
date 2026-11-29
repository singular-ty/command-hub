#!/usr/bin/env bash
# Command Hub launcher — refuses to come up half-configured.
#
#   scripts/hub-start.sh [--secure | --open-lab] [--port N] [--host H] [--build] [--check] [--no-iky]
#
#   --secure    (default) SECURE_MODE=1, HUB_OPEN_LAB off. Privileged surfaces need the hub token.
#   --open-lab  SECURE_MODE=0, HUB_OPEN_LAB=1, loopback only. The hub token is STILL generated and
#               enforced: lib/security/api-auth.ts always requires a configured token. Open lab only
#               relaxes the SECURE_MODE-gated behaviours. Never use on a reachable host.
#   --port N    listen port (default $PORT or 3000)
#   --host H    bind address (default 127.0.0.1). Non-loopback is refused in open-lab mode.
#   --build     run `next build` first when no production build exists.
#   --check     validate + print the resolved config (no secret values) and exit 0 without starting.
#   --no-iky    do not start the local iKy OSINT backend (also HUB_WITH_IKY=0). Default: start it via
#               scripts/iky/iky-native.sh when installed (scripts/iky/install-iky.sh --native); a missing
#               or failing iKy never blocks the hub. Lookups still need the IKY_OSINT_ENABLED ladder.
#
# Precedence: process env > .env.local > values this script derives. Secrets live in
# <HUB_LOCAL_DATA_DIR or ./local-data>/secrets/ (gitignored, dir 0700, files 0600).
#
# Exit codes: 0 ok · 2 usage · 3 token/secret problem · 4 unsafe host · 5 no production build
#
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail

ROOT="${HUB_START_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
MODE="secure"
CHECK=0
BUILD=0
HOST="${HUB_HOST:-127.0.0.1}"
PORT_ARG=""
WITH_IKY="${HUB_WITH_IKY:-1}"

die() { local code="$1"; shift; echo "hub-start: REFUSED: $*" >&2; exit "$code"; }
note() { echo "hub-start: $*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --secure) MODE="secure" ;;
    --open-lab) MODE="open-lab" ;;
    --check) CHECK=1 ;;
    --build) BUILD=1 ;;
    --no-iky) WITH_IKY=0 ;;
    --port) [ $# -ge 2 ] || die 2 "--port needs a value"; PORT_ARG="$2"; shift ;;
    --host) [ $# -ge 2 ] || die 2 "--host needs a value"; HOST="$2"; shift ;;
    -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) die 2 "unknown argument: $1" ;;
  esac
  shift
done

cd "$ROOT"

# --- 1. .env.local (safe parse: KEY=VALUE only, never eval'd; env already set wins) ----------
ENV_LOCAL="$ROOT/.env.local"
if [ -f "$ENV_LOCAL" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"
    case "$line" in ''|'#'*) continue ;; esac
    line="${line#export }"
    key="${line%%=*}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [ "$key" != "$line" ] || continue
    val="${line#*=}"
    if [[ "$val" =~ ^\"(.*)\"$ ]] || [[ "$val" =~ ^\'(.*)\'$ ]]; then val="${BASH_REMATCH[1]}"; fi
    [ -n "$val" ] || continue
    if [ -z "${!key:-}" ]; then export "$key=$val"; fi
  done < "$ENV_LOCAL"
fi

# --- 2. secrets: generated local files, 0600, never printed -----------------------------------
LOCAL_DATA="${HUB_LOCAL_DATA_DIR:-$ROOT/local-data}"
SECRETS="$LOCAL_DATA/secrets"

gen_secret() { node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))'; }

file_mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }
file_owner() { stat -c '%u' "$1" 2>/dev/null || stat -f '%u' "$1"; }

# load_secret <VAR> <file-name> <label>
load_secret() {
  local var="$1" file="$SECRETS/$2" label="$3" val mode
  if [ ! -e "$file" ]; then
    ( umask 077; mkdir -p "$SECRETS"; chmod 700 "$SECRETS"; gen_secret > "$file.tmp.$$" && mv "$file.tmp.$$" "$file" )
    chmod 600 "$file"
    note "generated $label at $file (0600)"
  fi
  [ -f "$file" ] || die 3 "$label path $file is not a regular file"
  [ "$(file_owner "$file")" = "$(id -u)" ] || die 3 "$label file $file is not owned by $(id -un)"
  mode="$(file_mode "$file")"
  case "$mode" in 600|400) ;; *) die 3 "$label file $file has mode $mode; must be 600 or 400 (chmod 600 '$file')" ;; esac
  val="$(tr -d '\r\n' < "$file")"
  [ "${#val}" -ge 32 ] || die 3 "$label in $file is shorter than 32 characters"
  case "$val" in *placeholder*|*changeme*|*CHANGE_ME*) die 3 "$label in $file is a placeholder" ;; esac
  local preset="${!var:-}"
  if [ -n "$preset" ] && [ "$preset" != "$val" ]; then
    die 3 "$var is set in the environment/.env.local and differs from $file. Remove it, or write it into $file (0600)."
  fi
  export "$var=$val"
}

load_secret HUB_API_TOKEN hub-api-token "hub API token"
load_secret COMMANDER_TOKEN_SECRET commander-token-secret "commander token secret"
# N6: separate credentials so the everyday hub token can neither mint nor approve.
load_secret HUB_MINT_TOKEN hub-mint-token "Commander mint token"
load_secret HUB_APPROVER_TOKEN hub-approver-token "approver token"
if [ "$HUB_MINT_TOKEN" = "$HUB_API_TOKEN" ] || [ "$HUB_APPROVER_TOKEN" = "$HUB_API_TOKEN" ] || [ "$HUB_MINT_TOKEN" = "$HUB_APPROVER_TOKEN" ]; then
  die 3 "HUB_API_TOKEN, HUB_MINT_TOKEN and HUB_APPROVER_TOKEN must all differ"
fi

# --- 3. mode + bind host -------------------------------------------------------------------
is_loopback() { case "$1" in 127.*|localhost|::1) return 0 ;; *) return 1 ;; esac; }
if [ "$MODE" = "secure" ]; then
  export SECURE_MODE=1
  unset HUB_OPEN_LAB
else
  is_loopback "$HOST" || die 4 "--open-lab binds loopback only (got --host $HOST). Use --secure for a reachable host."
  export SECURE_MODE=0
  export HUB_OPEN_LAB=1
fi
export PORT="${PORT_ARG:-${PORT:-3000}}"
[[ "$PORT" =~ ^[0-9]+$ ]] || die 2 "port must be numeric (got $PORT)"

# --- 4. local model: prefer llama3.2, else a pulled chat model that exists --------------------
export OLLAMA_BASE_URL="${OLLAMA_BASE_URL:-http://127.0.0.1:11434}"
MODEL_SOURCE="env"
if [ -z "${OLLAMA_OPS_MODEL:-}" ]; then
  picked="$(node -e '
    const base = process.argv[1].replace(/\/+$/, "")
    const ac = new AbortController(); setTimeout(() => ac.abort(), 2500).unref()
    fetch(base + "/api/tags", { signal: ac.signal }).then(r => r.json()).then(j => {
      const ms = (j.models || []).map(m => ({ name: m.name || m.model, caps: m.capabilities || [] }))
      const chat = ms.filter(m => !/embed/i.test(m.name) && !m.caps.includes("embedding") && !m.caps.includes("vision") && !/moondream|llava|minicpm-v|bakllava/i.test(m.name))
      const llama = chat.find(m => /^llama3\.2(:|$)/.test(m.name))
      process.stdout.write((llama || chat[0] || { name: "" }).name)
    }).catch(() => process.stdout.write(""))
  ' "$OLLAMA_BASE_URL")"
  if [ -n "$picked" ]; then
    export OLLAMA_OPS_MODEL="$picked"; MODEL_SOURCE="ollama:/api/tags"
  else
    MODEL_SOURCE="none (Ollama unreachable or no chat model pulled; AI Ops will show unavailable)"
  fi
fi
if [ -z "${BRAIN_OLLAMA_MODEL:-}" ] && [ -n "${OLLAMA_OPS_MODEL:-}" ]; then export BRAIN_OLLAMA_MODEL="$OLLAMA_OPS_MODEL"; fi

# --- 5. SYMTRAIN engines + python (only when they really exist on this box) -------------------
if [ -z "${SYMTRAIN_ENGINES_DIR:-}" ]; then
  for d in "$ROOT/../singular-ty-engines" "$ROOT/../symtrain-real" /workspace/symtrain-real /workspace/singular-ty-engines; do
    if [ -f "$d/symtrain/python/train_real.py" ]; then export SYMTRAIN_ENGINES_DIR="$(cd "$d" && pwd)"; break; fi
  done
fi
if [ -z "${SYMTRAIN_PYTHON:-}" ]; then
  for p in "${SYMTRAIN_ENGINES_DIR:-/nonexistent}/.venv/bin/python" "$ROOT/../symtrain-venv/bin/python" /workspace/symtrain-venv/bin/python; do
    if [ -x "$p" ]; then export SYMTRAIN_PYTHON="$p"; break; fi
  done
fi
export GLYPHSNAP_DATA_DIR="${GLYPHSNAP_DATA_DIR:-$LOCAL_DATA/glyphsnap}"
export IKY_OSINT_ENABLED="${IKY_OSINT_ENABLED:-0}"
export IKY_API_URL="${IKY_API_URL:-http://127.0.0.1:5000}"
case "$WITH_IKY" in 0|false|no|off) WITH_IKY=0 ;; *) WITH_IKY=1 ;; esac
export NODE_ENV=production

# --- 6. report (never secret values) ---------------------------------------------------------
cat >&2 <<REPORT
hub-start: mode=$MODE host=$HOST port=$PORT
hub-start: SECURE_MODE=${SECURE_MODE} HUB_OPEN_LAB=${HUB_OPEN_LAB:-}
hub-start: HUB_API_TOKEN=<set, ${#HUB_API_TOKEN} chars, $SECRETS/hub-api-token>
hub-start: COMMANDER_TOKEN_SECRET=<set, ${#COMMANDER_TOKEN_SECRET} chars>
hub-start: OLLAMA_BASE_URL=$OLLAMA_BASE_URL OLLAMA_OPS_MODEL=${OLLAMA_OPS_MODEL:-<unset>} ($MODEL_SOURCE) BRAIN_OLLAMA_MODEL=${BRAIN_OLLAMA_MODEL:-<unset>}
hub-start: SYMTRAIN_ENGINES_DIR=${SYMTRAIN_ENGINES_DIR:-<not found>} SYMTRAIN_PYTHON=${SYMTRAIN_PYTHON:-<not found>}
hub-start: GLYPHSNAP_DATA_DIR=$GLYPHSNAP_DATA_DIR IKY_OSINT_ENABLED=$IKY_OSINT_ENABLED
hub-start: IKY_API_URL=$IKY_API_URL HUB_WITH_IKY=$WITH_IKY
REPORT

if [ "$CHECK" = 1 ]; then note "check ok (not starting)"; exit 0; fi

# --- 6b. iKy OSINT backend (separate GPL-3.0 process, loopback only; never blocks the hub) ----
if [ "$WITH_IKY" = 1 ]; then
  if bash "$ROOT/scripts/iky/iky-native.sh" start; then :; else
    note "iKy not started (exit $?). The hub still starts; /offsec/iky will say 'iKy not running'. Install: scripts/iky/install-iky.sh --native, or pass --no-iky."
  fi
fi

# --- 7. production build, then next start ----------------------------------------------------
if [ ! -f "$ROOT/.next/BUILD_ID" ]; then
  [ "$BUILD" = 1 ] || die 5 "no production build in $ROOT/.next. Run 'npm run build' or pass --build."
  note "building (next build)…"
  npx --no-install next build
fi
note "starting next on http://$HOST:$PORT"
exec npx --no-install next start -H "$HOST" -p "$PORT"
