#!/data/data/com.termux/files/usr/bin/bash
# AURORA "Run here": the hub + the small local AI on this phone (Termux, ARM64).
#   aurora-run-here.sh [start]   unpack (first run, asks the ZIP password), then start (asks the AURORA passphrase)
#   aurora-run-here.sh stop | status | unpack
# Everything lives in Termux private storage ($HOME/aurora), never on /sdcard. Hub and AI listen on 127.0.0.1 only.
. "$HOME/.aurora-phone/bin/aurora-common.sh"
cmd="${1:-start}"
RUNLOG="$LOG/run-here.log"
node_ok() { have node && have ollama; }

need_pkgs() {
  node_ok && return 0
  warn "this phone needs two Termux packages first: nodejs-lts and ollama (about 150 MB)."
  ask_yes "Install them now?" || fail "cannot run without them"
  pkg install -y nodejs-lts ollama || fail "package install failed (check internet / storage)"
}

unpack() {
  local z need
  z="$(latest_zip)"; [ -n "$z" ] || z="$(ls -1t "$ZIP_DIR"/AURORA-*enc*.zip 2>/dev/null | head -1)"
  [ -n "$z" ] || fail "no AURORA zip found in $ZIP_DIR (copy AURORA-phone-...-enc.zip there first)"
  need=$(( $(stat -c %s "$z") / 1048576 + 250 ))
  [ "$(free_mb "$HOME")" -gt "$need" ] || fail "not enough free space: need about ${need} MB, have $(free_mb "$HOME") MB"
  have 7zz || pkg install -y 7zip || fail "7-Zip missing"
  mkdir -p "$AURORA_HOME"; chmod 700 "$AURORA_HOME"
  say "unpacking $(basename "$z") into Termux private storage."
  say "7-Zip will ask for the ZIP password (it is in AURORA-zip-password.txt on your laptop). Typing is hidden."
  # skip the PC-only parts if this is the full USB build: x64 runtimes, PC Ollama builds, the 14b model (too big for a phone)
  stty -echo 2>/dev/null; local rc=0
  7zz x -y -bb0 -bsp0 -o"$AURORA_HOME" "$z" -xr'!runtime' -xr'!ollama-win' -xr'!ollama-linux' \
      -x'!AURORA/ai/models/blobs/sha256-25bb9ad6ab7dfe4b5fcff944facdf09e3a035a7d04dcf6e2de5f566e102efec8' \
      -x'!AURORA/ai/models/manifests/registry.ollama.ai/huihui_ai/qwen3-abliterated/14b' \
      -x'!AURORA/ai/models/manifests-v2/ollama.com/huihui_ai/qwen3-abliterated/14b' || rc=$?
  stty echo 2>/dev/null; echo; [ "$rc" = 0 ] || fail "unpack failed (wrong password, or the zip is damaged)"
  [ -f "$AURORA_DIR/app/server.js" ] || fail "unpacked, but app/server.js is missing"
  zip_sha "$z" > "$AURORA_DIR/.aurora-zip.sha256"
  # phone default model: the small one (0.6b); the hub falls back to whatever model is actually on the phone
  printf '{\n "port": 3300,\n "ollamaPort": 11500,\n "model": "huihui_ai/qwen3-abliterated:0.6b"\n}\n' > "$AURORA_DIR/config/aurora.json"
  chmod -R go-rwx "$AURORA_DIR"
  say "unpacked OK ($(du -sh "$AURORA_DIR" | cut -f1))"
}

status() {
  local f="$AURORA_DIR/data/run/aurora.json"
  if [ -f "$f" ] && kill -0 "$(sed -n 's/.*"launcherPid": *\([0-9]*\).*/\1/p' "$f")" 2>/dev/null; then
    say "running: $(sed -n 's/.*"url": *"\([^"]*\)".*/\1/p' "$f")  model $(sed -n 's/.*"model": *"\([^"]*\)".*/\1/p' "$f")"
  else say "not running on this phone"; fi
  free -m | awk 'NR<=2'
}

case "$cmd" in
  stop)   [ -d "$AURORA_DIR" ] && (cd "$AURORA_DIR" && node launcher/aurora-boot.mjs stop); have termux-wake-unlock && termux-wake-unlock; pause_exit 0 ;;
  status) status; pause_exit 0 ;;
  unpack) need_pkgs; unpack; pause_exit 0 ;;
  start)  ;;
  *) sed -n '2,5p' "$0"; exit 2 ;;
esac

need_pkgs
[ -f "$AURORA_DIR/app/server.js" ] || unpack
port_free 3300 || { status; say "AURORA (or something else) already uses port 3300 here"; open_url "http://localhost:3300"; pause_exit 0; }
have termux-wake-lock && termux-wake-lock   # keep Android from freezing the hub while the screen is off
{ echo "=== $(date '+%F %T') run-here start"; free -m | awk 'NR==2{print "mem_used_mb_before=" $3 " avail=" $7}'; } >> "$RUNLOG"
say "starting AURORA on this phone. Enter your AURORA passphrase when asked."
say "first start on a phone takes a while (the hub is big). Leave this screen open; Ctrl+C stops it."
cd "$AURORA_DIR" || fail "no $AURORA_DIR"
# watcher: log RAM once the hub is up
( for _ in $(seq 1 120); do sleep 5; [ -f data/run/aurora.json ] && { free -m | awk 'NR==2{print "mem_used_mb_ready=" $3 " avail=" $7}' >> "$RUNLOG"; break; }; done ) &
node launcher/aurora-boot.mjs start --port 3300 2>&1 | tee -a "$RUNLOG"
have termux-wake-unlock && termux-wake-unlock
pause_exit 0