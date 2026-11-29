#!/usr/bin/env bash
# Run the iKy backend (kennbroorg/iKy, GPL-3.0) natively next to a non-docker hub.
#
#   scripts/iky/iky-native.sh start|stop|status
#
# Loopback only: Redis 127.0.0.1:${IKY_REDIS_PORT:-56379}, iKy API 127.0.0.1:${IKY_API_PORT:-5000}.
# Needs: scripts/iky/install-iky.sh --native (venv in $IKY_SRC_DIR/.venv-iky) and redis-server.
# State (pids, logs): ${IKY_STATE_DIR:-$HUB_LOCAL_DATA_DIR/iky or ./local-data/iky} (gitignored).
#
# Exit codes: 0 ok · 2 usage · 3 not installed · 4 failed to come up
#
# Hub integration: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DIR="${IKY_SRC_DIR:-${HOME}/.local/share/command-hub/iky}"
VENV="$DIR/.venv-iky"
STATE="${IKY_STATE_DIR:-${HUB_LOCAL_DATA_DIR:-$ROOT/local-data}/iky}"
RPORT="${IKY_REDIS_PORT:-56379}"
APORT="${IKY_API_PORT:-5000}"
IKY_PIN="f223ad5114eb05c821531ba34042e23d941db735"

note() { echo "iky-native: $*" >&2; }
die() { local code="$1"; shift; echo "iky-native: FAILED: $*" >&2; exit "$code"; }

alive() { [ -f "$STATE/$1.pid" ] && kill -0 "$(cat "$STATE/$1.pid")" 2>/dev/null; }
api_up() {
  "$VENV/bin/python" - "$APORT" <<'PY' 2>/dev/null
import json, sys, urllib.request
with urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/tasklist", timeout=3) as r:
    sys.exit(0 if isinstance(json.load(r).get("modules"), list) else 1)
PY
}

cmd="${1:-status}"
case "$cmd" in
  start)
    [ -x "$VENV/bin/uvicorn" ] || die 3 "no iKy venv at $VENV. Run scripts/iky/install-iky.sh --native"
    command -v redis-server >/dev/null || die 3 "redis-server not on PATH (apt install redis-server)"
    head="$(git -C "$DIR" rev-parse HEAD 2>/dev/null || echo '?')"
    [ "$head" = "$IKY_PIN" ] || note "WARNING: $DIR HEAD=$head is not the pinned $IKY_PIN"
    mkdir -p "$STATE"; chmod 700 "$STATE"
    export CELERY_BROKER_URL="redis://127.0.0.1:$RPORT/0" CELERY_RESULT_BACKEND="redis://127.0.0.1:$RPORT/0"
    if ! alive redis; then
      redis-server --bind 127.0.0.1 --port "$RPORT" --save "" --appendonly no --protected-mode yes \
        --daemonize yes --pidfile "$STATE/redis.pid" --logfile "$STATE/redis.log"
      sleep 0.5
    fi
    cd "$DIR/backend"
    if ! alive celery; then
      nohup "$VENV/bin/celery" -A celery_worker.celery worker --loglevel=INFO --concurrency=4 >"$STATE/celery.log" 2>&1 &
      echo $! >"$STATE/celery.pid"
    fi
    if ! alive api; then
      nohup "$VENV/bin/uvicorn" main:app --host 127.0.0.1 --port "$APORT" >"$STATE/uvicorn.log" 2>&1 &
      echo $! >"$STATE/api.pid"
    fi
    for _ in $(seq 1 40); do api_up && { note "iKy API up on http://127.0.0.1:$APORT (redis 127.0.0.1:$RPORT, logs $STATE)"; exit 0; }; sleep 0.5; done
    die 4 "iKy API did not answer /tasklist on 127.0.0.1:$APORT within 20s (see $STATE/uvicorn.log)"
    ;;
  stop)
    for p in api celery; do alive "$p" && kill "$(cat "$STATE/$p.pid")" 2>/dev/null || true; rm -f "$STATE/$p.pid"; done
    if alive redis; then
      kill "$(cat "$STATE/redis.pid")" 2>/dev/null || true
      for _ in $(seq 1 20); do alive redis || break; sleep 0.25; done
    fi
    alive redis || rm -f "$STATE/redis.pid"
    note "stopped"
    ;;
  status)
    for p in redis celery api; do note "$p: $(alive "$p" && echo running || echo stopped)"; done
    if [ -x "$VENV/bin/python" ] && api_up; then note "API /tasklist: OK on 127.0.0.1:$APORT"; else note "API /tasklist: not answering on 127.0.0.1:$APORT"; fi
    ;;
  *) die 2 "usage: $0 start|stop|status" ;;
esac
