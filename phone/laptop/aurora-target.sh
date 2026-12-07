#!/usr/bin/env bash
# AURORA target-side helper. The phone's "Deploy to laptop" runs this over SSH on the paired Linux/WSL machine.
#   aurora-target.sh info   <AURORA dir>            what is installed (KEY=VALUE lines)
#   aurora-target.sh unpack <zip> <AURORA dir>      unpack the encrypted zip (7-Zip asks for the zip password on YOUR screen)
#   aurora-target.sh start  <AURORA dir> <port>     start AURORA on 127.0.0.1:<port> (asks for the AURORA passphrase)
# Nothing listens beyond 127.0.0.1; the phone reaches it only through its own SSH tunnel.
set -euo pipefail
say() { echo "[aurora-target] $*"; }
find7z() { for c in "$HOME/.aurora-sshd/bin/7zz" 7zz 7z 7za; do command -v "$c" >/dev/null 2>&1 && { command -v "$c"; return; }; [ -x "$c" ] && { echo "$c"; return; }; done; return 1; }
cmd="${1:-}"; shift || true
case "$cmd" in
  info)
    d="${1:?AURORA dir}"
    echo "HAS_APP=$([ -f "$d/app/server.js" ] && echo 1 || echo 0)"
    echo "HAS_NODE=$({ [ -x "$d/runtime/node-linux-x64/bin/node" ] || command -v node >/dev/null; } && echo 1 || echo 0)"
    echo "HAS_LOCAL_AI=$({ [ -x "$d/ai/ollama-linux/bin/ollama" ] || [ -f "$d/ai/ollama-linux/bin/ollama" ] || command -v ollama >/dev/null; } && echo 1 || echo 0)"
    echo "FULL_BUILD=$([ -f "$d/ai/ollama-linux/bin/ollama" ] && [ -f "$d/runtime/node-linux-x64/bin/node" ] && echo 1 || echo 0)"
    echo "ZIP_SHA=$(cat "$d/.aurora-zip.sha256" 2>/dev/null | awk '{print $1}')"
    echo "FREE_GB=$(df -Pk "$(dirname "$d")" 2>/dev/null | awk 'NR==2{printf "%.1f", $4/1048576}')"
    echo "SEVENZIP=$(find7z >/dev/null && echo 1 || echo 0)"
    ;;
  unpack)
    zip="${1:?zip}"; d="${2:?AURORA dir}"; z="$(find7z)" || { say "no 7-Zip here (run aurora-sshd.sh setup, or install p7zip)"; exit 3; }
    parent="$(dirname "$d")"; mkdir -p "$parent"
    say "unpacking $(basename "$zip") into $parent (type the ZIP password when 7-Zip asks)"
    # an existing install keeps its own hub data (accounts, passphrase-locked env, chats): back it up, unpack, put it back
    keep=""; if [ -d "$d/app/data" ]; then keep="$parent/.aurora-keep-$(date +%Y%m%d-%H%M%S)"; mkdir -p "$keep"; cp -a "$d/app/data" "$keep/"; [ -f "$d/config/env.enc" ] && cp -a "$d/config/env.enc" "$keep/"; fi
    stty -echo 2>/dev/null || true   # 7-Zip on Linux would otherwise show the password while you type
    rc=0; "$z" x -y -bb0 -bsp0 -o"$parent" "$zip" || rc=$?; stty echo 2>/dev/null || true; echo
    [ "$rc" = 0 ] || { say "unpack failed (wrong password?)"; exit 4; }
    if [ -n "$keep" ]; then cp -a "$keep/data/." "$d/app/data/"; [ -f "$keep/env.enc" ] && cp -a "$keep/env.enc" "$d/config/env.enc"; say "kept this machine's own hub data (backup: $keep)"; fi
    [ -f "$d/app/server.js" ] || { say "unpacked, but $d/app/server.js is missing (zip root is not AURORA/?)"; exit 4; }
    sha256sum "$zip" | awk '{print $1}' > "$d/.aurora-zip.sha256"
    say "unpacked OK"
    ;;
  start)
    d="${1:?AURORA dir}"; port="${2:-3310}"
    if timeout 2 bash -c "exec 3<>/dev/tcp/127.0.0.1/$port" 2>/dev/null; then
      if curl -fsS -m 3 "http://127.0.0.1:$port/boot" >/dev/null 2>&1; then say "AURORA already answering on 127.0.0.1:$port"; echo "[AURORA] READY http://localhost:$port (already running)"; while sleep 3600; do :; done; fi
      say "port $port is busy with something else; pick another port in the phone menu"; exit 5
    fi
    cd "$d"
    if [ -x runtime/node-linux-x64/bin/node ] || [ -f runtime/node-linux-x64/bin/node ]; then exec bash aurora.sh start --port "$port" --no-browser --no-invite
    else exec node launcher/aurora-boot.mjs start --port "$port" --no-browser --no-invite; fi
    ;;
  *) sed -n '2,6p' "$0"; exit 2 ;;
esac