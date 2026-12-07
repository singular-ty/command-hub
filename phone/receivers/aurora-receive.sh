#!/usr/bin/env bash
# AURORA receiver for Linux/Mac: download the locked zip from a phone's "Share nearby" link, check it, unlock it, run it.
#   bash aurora-receive.sh '<link from the phone>' <sha256 from the phone> [dest dir]
set -euo pipefail
url="${1:?link}"; want="${2:?sha256}"; dest="${3:-$HOME/AURORA-received}"
say() { printf '\033[1;36m[AURORA]\033[0m %s\n' "$*"; }
[[ "$url" =~ ^http://(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.) ]] || { echo "that link is not on a local network; refusing"; exit 2; }
mkdir -p "$dest"; name="$(basename "$url")"; zip="$dest/$name"
say "downloading to $zip ..."; curl -fL --progress-bar -o "$zip" "$url"
got="$( (sha256sum "$zip" 2>/dev/null || shasum -a 256 "$zip") | awk '{print $1}')"
[ "$got" = "$want" ] || { rm -f "$zip"; echo "sha256 MISMATCH (got $got). File deleted. Ask for a new link."; exit 4; }
say "sha256 OK ($got)"
z=""; for c in 7zz 7z 7za; do command -v "$c" >/dev/null && { z="$c"; break; }; done
[ -n "$z" ] || { say "7-Zip is needed for the AES-256 zip (Debian/Ubuntu: sudo apt install 7zip, Mac: brew install sevenzip). Then run again."; exit 3; }
say "7-Zip will ask for the ZIP password (typing is hidden)."
stty -echo 2>/dev/null || true; rc=0; "$z" x -y -bb0 -bsp0 -o"$dest" "$zip" || rc=$?; stty echo 2>/dev/null || true; echo; [ "$rc" = 0 ] || { echo "unlock failed (wrong password?)"; exit 4; }
root="$dest/AURORA"; say "unpacked into $root"
if [ -f "$root/runtime/node-linux-x64/bin/node" ] && [ "$(uname -m)" = x86_64 ]; then exec bash "$root/aurora.sh"
elif command -v node >/dev/null; then cd "$root" && exec node launcher/aurora-boot.mjs start
else say "Install Node.js 20+ (and optionally Ollama for local AI), then: cd '$root' && node launcher/aurora-boot.mjs start"; fi