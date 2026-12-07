#!/usr/bin/env bash
# Encrypt your hub's .env.local onto this stick as config/env.enc. Run it YOURSELF on your main machine (WSL):
#
#   bash /mnt/<drive>/AURORA/make-env.sh                     # default: ~/command-hub/.env.local
#   bash /mnt/<drive>/AURORA/make-env.sh /path/to/.env.local [--force] [--exclude REGEX]...
#
# You choose the passphrase (asked twice, hidden). Plaintext never lands on the stick: the file is read, filtered
# (burned keys + host paths dropped, missing hub tokens generated) and written only as AES-256-GCM + scrypt.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
IN="${1:-$HOME/command-hub/.env.local}"
[ $# -gt 0 ] && shift
[ -f "$IN" ] || { echo "no env file at $IN" >&2; exit 1; }
NODE="$ROOT/runtime/node-linux-x64/bin/node"
if ! "$NODE" -e 0 2>/dev/null; then NODE="$(command -v node || true)"; fi
[ -n "$NODE" ] || { echo "need node (the stick's runtime or a system node >= 18)" >&2; exit 1; }
exec "$NODE" "$ROOT/launcher/aurora-boot.mjs" encrypt-env --in "$IN" --out "$ROOT/config/env.enc" "$@"
