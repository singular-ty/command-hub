#!/usr/bin/env bash
# Tailscale for AURORA "Remote in", laptop side, in WSL user space: no root, no admin, no Windows firewall change.
# tailscaled runs with --tun=userspace-networking, so tailnet peers reach only the ports listening here (the SSH door
# on 22022); the hub itself stays on 127.0.0.1 and is reached through SSH. Nothing is exposed to the internet.
#   bash aurora-tailscale.sh install     download the official static build (pkgs.tailscale.com) into ~/.aurora-tailscale
#   bash aurora-tailscale.sh start       start tailscaled (user mode)
#   bash aurora-tailscale.sh login       prints a login link: open it and sign in (YOUR step: chris@... or GitHub)
#   bash aurora-tailscale.sh status | ip | stop
set -euo pipefail
T="${AURORA_TS_HOME:-$HOME/.aurora-tailscale}"; SOCK="$T/tailscaled.sock"
ts() { "$T/bin/tailscale" --socket="$SOCK" "$@"; }
say() { echo "[aurora-tailscale] $*"; }
case "${1:-status}" in
  install)
    mkdir -p "$T/bin" "$T/state"; chmod 700 "$T"
    v="$(curl -fsSL 'https://pkgs.tailscale.com/stable/?mode=json' | python3 -c 'import sys,json; print(json.load(sys.stdin)["Tarballs"]["amd64"])')"
    cd "$T" && curl -fsSLO "https://pkgs.tailscale.com/stable/$v" && curl -fsSLO "https://pkgs.tailscale.com/stable/$v.sha256"
    echo "$(cat "$v.sha256")  $v" | sha256sum -c - >/dev/null && say "download verified ($v)"
    tar xzf "$v" && cp "${v%.tgz}"/tailscale "${v%.tgz}"/tailscaled bin/ && rm -rf "${v%.tgz}" "$v" "$v.sha256"
    bin/tailscale version | head -1 ;;
  start)
    if ts status >/dev/null 2>&1 || ts status 2>&1 | grep -qi 'logged out\|NeedsLogin'; then say "tailscaled already running"; exit 0; fi
    nohup "$T/bin/tailscaled" --tun=userspace-networking --statedir="$T/state" --socket="$SOCK" --port=41641 > "$T/tailscaled.log" 2>&1 &
    sleep 2; say "tailscaled started (pid $!)" ;;
  login)
    say "open the link below on any device and sign in (this is YOUR step). Machine name: fortune"
    nohup "$T/bin/tailscale" --socket="$SOCK" up --hostname=fortune --accept-dns=false --timeout=0 > "$T/login.log" 2>&1 &
    for _ in $(seq 1 30); do grep -qoE "https://login\.tailscale\.com/[^ ]+" "$T/login.log" 2>/dev/null && break; ts status >/dev/null 2>&1 && break; sleep 1; done
    grep -m1 -oE "https://login\.tailscale\.com/[^ ]+" "$T/login.log" || ts status ;;
  status) ts status 2>&1 | head -20 ;;
  ip) ts ip -4 ;;
  stop) pkill -f "$T/bin/tailscaled" && say stopped || say "not running" ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac