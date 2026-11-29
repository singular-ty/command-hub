#!/usr/bin/env bash
# Start (or restart) the local Whisper STT sidecar. Generates PHONE_STT_TOKEN once (0600) and makes
# sure .env.local carries PHONE_STT_URL + PHONE_STT_TOKEN so the hub container can call it.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VENV="${PHONE_STT_VENV:-$HOME/.local/share/command-hub/whisper-venv}"
CFG="$HOME/.config/command-hub"; mkdir -p "$CFG"; chmod 700 "$CFG"
TOK="$CFG/stt.token"
[ -s "$TOK" ] || { (umask 077; head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$TOK"); }
chmod 600 "$TOK"
GW="$(docker network inspect command-hub_default --format '{{(index .IPAM.Config 0).Gateway}}' 2>/dev/null || echo 172.18.0.1)"
ENVF="$REPO/.env.local"
touch "$ENVF"; chmod 600 "$ENVF"
grep -q '^PHONE_STT_TOKEN=' "$ENVF" || printf 'PHONE_STT_TOKEN=%s\n' "$(cat "$TOK")" >> "$ENVF"
grep -q '^PHONE_STT_URL=' "$ENVF" || printf 'PHONE_STT_URL=http://%s:9310\n' "$GW" >> "$ENVF"
[ -x "$VENV/bin/python" ] || { echo "run: bash scripts/addins/install.sh voice-pipeline first"; exit 2; }
pkill -f "scripts/phone-suite/stt_server.py" 2>/dev/null || true
LOG="$HOME/.local/share/command-hub/stt-sidecar.log"
PHONE_STT_TOKEN="$(cat "$TOK")" PHONE_STT_BIND="127.0.0.1,$GW" nohup "$VENV/bin/python" "$REPO/scripts/phone-suite/stt_server.py" > "$LOG" 2>&1 &
for i in $(seq 1 60); do grep -q 'hub-stt ready' "$LOG" && break; sleep 1; done
tail -3 "$LOG"
echo "sidecar bound to 127.0.0.1 + $GW:9310 (docker bridge only). Restart the hub container to load PHONE_STT_* from .env.local."
