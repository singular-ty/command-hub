#!/usr/bin/env bash
# Phone Line add-in: webhook gate (127.0.0.1:9311, phone-suite paths only) + optional cloudflared
# quick tunnel pointed at the gate (never at :3100). Prints the PUBLIC_BASE_URL to put in .env.local
# and the three Twilio webhook URLs. Installs cloudflared into ~/.local/bin only if you pass --tunnel.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LOGD="$HOME/.local/share/command-hub"; mkdir -p "$LOGD"
pkill -f "scripts/phone-suite/webhook_gate.py" 2>/dev/null || true
nohup python3 "$REPO/scripts/phone-suite/webhook_gate.py" > "$LOGD/webhook-gate.log" 2>&1 &
sleep 1; tail -1 "$LOGD/webhook-gate.log"
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9311/api/brain || true)
echo "gate check: non-phone path → HTTP $code (expect 404)"
if [ "${1:-}" != "--tunnel" ]; then
  echo "Next: bash scripts/addins/phone-line.sh --tunnel   (starts a cloudflared quick tunnel → gate)"
  exit 0
fi
BIN="$HOME/.local/bin"; mkdir -p "$BIN"
if ! command -v cloudflared >/dev/null && [ ! -x "$BIN/cloudflared" ]; then
  curl -fsSL -o "$BIN/cloudflared" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
  chmod +x "$BIN/cloudflared"
fi
CF="$(command -v cloudflared || echo "$BIN/cloudflared")"
pkill -f "cloudflared tunnel --url http://127.0.0.1:9311" 2>/dev/null || true
nohup "$CF" tunnel --no-autoupdate --url http://127.0.0.1:9311 > "$LOGD/cloudflared.log" 2>&1 &
for i in $(seq 1 30); do URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOGD/cloudflared.log" | head -1 || true); [ -n "$URL" ] && break; sleep 1; done
[ -n "${URL:-}" ] || { echo "tunnel URL not found yet; see $LOGD/cloudflared.log"; exit 3; }
echo "PUBLIC_BASE_URL=$URL   (add to .env.local, then restart the hub container)"
echo "Twilio number → Voice:   POST $URL/api/phone-suite/twilio/voice   status callback: $URL/api/phone-suite/twilio/status"
echo "Twilio number → Messaging: POST $URL/api/phone-suite/twilio/sms"
echo "Quick-tunnel URLs change on restart; use a named Cloudflare tunnel for a stable URL."
