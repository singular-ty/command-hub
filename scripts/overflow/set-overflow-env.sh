#!/usr/bin/env bash
# Set overflow-ladder keys in .env.local WITHOUT touching anything else (Venice, Supabase, hub
# token, …). Backs up first (chmod 600). Only allowlisted keys are accepted.
#
#   scripts/overflow/set-overflow-env.sh RUNPOD_OLLAMA_URL=http://host.docker.internal:11435
#   scripts/overflow/set-overflow-env.sh RUNPOD_TUNNEL_TIER=community
#   scripts/overflow/set-overflow-env.sh --unset RUNPOD_OLLAMA_URL
#   scripts/overflow/set-overflow-env.sh --api-key        # prompts silently for RUNPOD_API_KEY
#
# Then recreate the container so env_file is re-read:  docker compose up -d
set -euo pipefail
cd "$(dirname "$0")/../.."
ENV_FILE="${ENV_FILE:-.env.local}"
ALLOWED="RUNPOD_OLLAMA_URL RUNPOD_TUNNEL_TIER RUNPOD_ENDPOINT_URL RUNPOD_ENDPOINT_TIER RUNPOD_API_STYLE RUNPOD_CHAT_PATH RUNPOD_MODEL SPEND_GATE SPEND_GATE_FILE"

[[ $# -gt 0 ]] || { sed -n 2,12p "$0"; exit 1; }
touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
backup="$ENV_FILE.bak-$(date +%Y%m%d-%H%M%S)"
cp -p "$ENV_FILE" "$backup"; chmod 600 "$backup"

set_kv() {
  local key="$1" val="$2" tmp
  tmp="$(mktemp)"; chmod 600 "$tmp"
  grep -v -E "^${key}=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$key" "$val" >> "$tmp"
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
}
unset_kv() {
  local key="$1" tmp
  tmp="$(mktemp)"; chmod 600 "$tmp"
  grep -v -E "^${key}=" "$ENV_FILE" > "$tmp" || true
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
}
allowed() { [[ " $ALLOWED " == *" $1 "* ]]; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --unset)
      allowed "$2" || { echo "refuse: $2 not an overflow key" >&2; exit 2; }
      unset_kv "$2"; echo "unset $2"; shift 2 ;;
    --api-key)
      read -r -s -p "RUNPOD_API_KEY (input hidden): " k; echo
      [[ -n "$k" ]] || { echo "empty, skipped"; shift; continue; }
      set_kv RUNPOD_API_KEY "$k"; unset k; echo "set RUNPOD_API_KEY (value not printed)"; shift ;;
    *=*)
      key="${1%%=*}"; val="${1#*=}"
      allowed "$key" || { echo "refuse: $key not an overflow key (allowed: $ALLOWED)" >&2; exit 2; }
      if [[ "$key" == "RUNPOD_OLLAMA_URL" && ! "$val" =~ ^http://(127\.|localhost|host\.docker\.internal|10\.|192\.168\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|[a-z0-9-]+\.[a-z0-9-]+\.ts\.net) ]]; then
        echo "refuse: RUNPOD_OLLAMA_URL must be a private/tunnel address (ssh -L or Tailscale), not a public host" >&2; exit 2
      fi
      set_kv "$key" "$val"; echo "set $key=$val"; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done
echo "backup: $backup"
echo "next: docker compose up -d   (recreate so the hub reads the new env)"
