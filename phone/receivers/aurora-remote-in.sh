#!/usr/bin/env bash
# AURORA "Remote in" from any trusted Linux/Mac PC, over Tailscale only.
#   bash aurora-remote-in.sh <tailscale-name-or-100.x> [laptop|phone]
# Env: AURORA_SSH_KEY (default ~/.ssh/aurora_ed25519; set ~/.ssh/aurora_ed25519_sk to use a YubiKey), AURORA_PORT (3300)
set -euo pipefail
host="${1:?tailscale name or 100.x address}"; kind="${2:-laptop}"
key="${AURORA_SSH_KEY:-$HOME/.ssh/aurora_ed25519}"; [ -f "$key" ] || key="$HOME/.ssh/aurora_ed25519_sk"
port="${AURORA_PORT:-3300}"
say() { printf '\033[1;36m[AURORA]\033[0m %s\n' "$*"; }
[[ "$host" =~ ^100\.|\.ts\.net$|^[A-Za-z0-9-]+$ ]] || { echo "use the Tailscale name (e.g. fortune) or its 100.x address"; exit 2; }
if [ "$kind" = phone ]; then sp=8022; user="${AURORA_PHONE_USER:-u0_a478}"; run="bash ~/.aurora-phone/bin/aurora-run-here.sh start"
else sp=22022; user="${AURORA_USER:-s3v3n}"; run="bash ~/.aurora-phone-target/aurora-target.sh start '${AURORA_DIR:-/mnt/c/Users/FAVIENTES_5b2iczz/AURORA-portable-staging/AURORA}' $port"; fi
opener="xdg-open"; command -v open >/dev/null && [ "$(uname)" = Darwin ] && opener=open
( for _ in $(seq 1 150); do curl -s -o /dev/null -m 2 "http://127.0.0.1:$port/boot" && { say "opening http://localhost:$port"; $opener "http://localhost:$port" >/dev/null 2>&1 || true; break; }; sleep 2; done ) &
say "connecting to $host over Tailscale (key $key). Type your AURORA passphrase when asked; then log in with password + TOTP."
exec ssh -t -i "$key" -o IdentitiesOnly=yes -o ExitOnForwardFailure=yes -p "$sp" -L "127.0.0.1:$port:127.0.0.1:$port" "$user@$host" "$run"