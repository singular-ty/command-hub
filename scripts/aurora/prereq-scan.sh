#!/usr/bin/env bash
# AURORA BLACK prerequisite scan (Linux / WSL / macOS). Read-only: installs nothing, changes nothing.
# Writes setup-prompt.txt — a copy-paste prompt describing this machine for your own AI assistant.
set -uo pipefail
OUT="${1:-setup-prompt.txt}"
have() { command -v "$1" >/dev/null 2>&1; }
ver() { have "$1" && ("$@" 2>&1 | head -1) || echo "MISSING"; }
NODE=$(ver node --version); NPM=$(ver npm --version); GIT=$(ver git --version)
DOCKER=$(ver docker --version); COMPOSE=$(docker compose version 2>/dev/null | head -1 || echo MISSING)
PY=$(ver python3 --version); TS=$(ver tailscale version); OLLAMA=$(ver ollama --version)
OS=$(uname -srm 2>/dev/null); WSL=$(grep -qi microsoft /proc/version 2>/dev/null && echo yes || echo no)
MEM=$(awk '/MemTotal/ {printf "%.1f GiB", $2/1048576}' /proc/meminfo 2>/dev/null || sysctl -n hw.memsize 2>/dev/null)
DISK=$(df -h . 2>/dev/null | awk 'NR==2 {print $4" free"}')
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
problems=()
[[ "$NODE_MAJOR" -ge 20 ]] || problems+=("Node.js 20+ required (found: $NODE)")
[[ "$GIT" != MISSING ]] || problems+=("git required")
[[ "$DOCKER" != MISSING ]] || problems+=("Docker optional but recommended for the compose stack")
{
  echo "I am setting up the AURORA BLACK command hub from a git bundle. Help me finish setup step by step."
  echo "Do not ask me for secrets in chat; tell me which .env.local keys to fill in myself."
  echo ""
  echo "Machine: $OS (WSL: $WSL), RAM $MEM, disk $DISK"
  echo "node $NODE | npm $NPM | $GIT | $DOCKER | $COMPOSE | $PY | tailscale: $TS | ollama: $OLLAMA"
  echo ""
  if ((${#problems[@]})); then echo "Missing / outdated:"; printf -- '- %s\n' "${problems[@]}"; else echo "All required prerequisites present."; fi
  echo ""
  echo "Steps I expect: npm install; cp .env.example .env.local (keep SECURE_MODE=1, HUB_OPEN_LAB=0);"
  echo "npm run build; npm start on 127.0.0.1; mint a first-run operator invite with"
  echo "node scripts/aurora/invite.mjs create --purpose operator --role owner --label me; open the link; enroll password + TOTP."
  echo "Optional: join the operator's Tailscale tailnet to link pods. Never open a public tunnel."
} > "$OUT"
echo "wrote $OUT"
((${#problems[@]})) && { printf 'WARN: %s\n' "${problems[@]}"; exit 1; } || exit 0
