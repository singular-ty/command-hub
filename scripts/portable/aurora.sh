#!/usr/bin/env bash
# AURORA BLACK portable launcher (Linux x86_64):  bash aurora.sh [start|stop|status|pull|models|init|invite|token|verify|help]
# Runs the stick's own Node + Ollama from the stick. If the stick is mounted noexec, remount it with exec
# (e.g. udisksctl / your file manager usually mounts exFAT with exec; check `mount | grep <stick>`).
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE="$ROOT/runtime/node-linux-x64/bin/node"
[ -f "$NODE" ] || { echo "[AURORA] portable Node runtime missing: $NODE" >&2; exit 1; }
[ -x "$NODE" ] || chmod +x "$NODE" "$ROOT/ai/ollama-linux/bin/ollama" 2>/dev/null || true
if ! "$NODE" -e 0 2>/dev/null; then
  echo "[AURORA] cannot execute $NODE (stick mounted noexec?). Remount with exec and retry." >&2
  exit 1
fi
unset NODE_OPTIONS NODE_PATH
exec "$NODE" "$ROOT/launcher/aurora-boot.mjs" "$@"
