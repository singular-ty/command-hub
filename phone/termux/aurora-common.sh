# shellcheck shell=bash
# Shared helpers for the AURORA phone launcher (Termux). Sourced by every aurora-*.sh script.
AP="$HOME/.aurora-phone"                       # scripts, config, pairing (Termux private storage)
AURORA_HOME="${AURORA_HOME:-$HOME/aurora}"     # unpacked AURORA for "Run here" (Termux private storage, not /sdcard)
AURORA_DIR="$AURORA_HOME/AURORA"
ZIP_DIR="${AURORA_ZIP_DIR:-/sdcard/Documents/AURORA}"
PAIRED="${AURORA_PAIRED:-$AP/paired.conf}"                       # one device per line, see paired.conf.example
KNOWN="$AP/known_hosts"                        # pinned host keys of paired devices (HostKeyAlias = device name)
LOG="$AP/logs"
mkdir -p "$AP" "$LOG"; chmod 700 "$AP"
[ -f "$AP/config" ] && . "$AP/config"
# SSH key used for Deploy / Remote in. Switch to a YubiKey (FIDO2) key later by setting AURORA_SSH_KEY in ~/.aurora-phone/config.
AURORA_SSH_KEY="${AURORA_SSH_KEY:-$HOME/.ssh/aurora_ed25519}"

say()  { printf '\033[1;36m[AURORA]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[AURORA]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[AURORA] %s\033[0m\n' "$*"; pause_exit 1; }
pause_exit() { if [ -t 0 ]; then printf '\nPress Enter to close. '; read -r _ || true; fi; exit "${1:-0}"; }
have() { command -v "$1" >/dev/null 2>&1; }

# ask_choice "Title" item1 item2 ...  -> prints the chosen item (text menu; works with or without Termux:API)
ask_choice() {
  local title="$1"; shift; local i=1 c
  echo; say "$title"
  for c in "$@"; do printf '   %d) %s\n' "$i" "$c"; i=$((i+1)); done
  printf '   Type a number and press Enter: '; read -r c
  [[ "$c" =~ ^[0-9]+$ ]] && [ "$c" -ge 1 ] && [ "$c" -le $# ] || return 1
  eval "echo \"\${$c}\""
}
ask_yes() { local a; printf '%s [y/N] ' "$1"; read -r a; [[ "$a" =~ ^[Yy] ]]; }

latest_zip() {  # newest AURORA encrypted zip on the phone (phone build preferred over the full USB build)
  ls -1t "$ZIP_DIR"/AURORA-phone-*-enc.zip 2>/dev/null | head -1 || true
}
zip_sha() {  # cached sha256 of a zip (computed once, kept next to it as .sha256)
  local z="$1" s="$1.sha256"
  if [ -f "$s" ] && [ "$s" -nt "$z" ]; then awk '{print $1}' "$s"; return; fi
  say "computing sha256 of $(basename "$z") (one time)..." >&2
  sha256sum "$z" | awk '{print $1}' | tee "$s.tmp" >/dev/null && awk -v n="$(basename "$z")" '{print $1 "  " n}' "$s.tmp" > "$s" && rm -f "$s.tmp"
  awk '{print $1}' "$s"
}
free_mb() { df -Pm "${1:-$HOME}" | awk 'NR==2{print $4}'; }
wifi_ip() {  # phone address on Wi-Fi or on its own hotspot
  local ifc ip
  for ifc in wlan0 swlan0 ap0 wlan1 rndis0; do
    ip="$(ifconfig "$ifc" 2>/dev/null | awk '/inet /{print $2; exit}')"
    [ -n "$ip" ] && { echo "$ip"; return; }
  done
  ifconfig 2>/dev/null | awk '/inet /{print $2}' | grep -Ev '^(127\.|100\.)' | head -1
}
port_free() { ! timeout 2 bash -c "exec 3<>/dev/tcp/127.0.0.1/$1" 2>/dev/null; }
open_url() { if have termux-open-url; then termux-open-url "$1"; else xdg-open "$1" 2>/dev/null || say "open $1 in your browser"; fi; }
wait_http() {  # wait_http URL SECONDS
  local end=$((SECONDS + $2))
  while [ $SECONDS -lt $end ]; do curl -fs -o /dev/null -m 3 "$1" && return 0; curl -s -o /dev/null -m 3 -w '%{http_code}' "$1" 2>/dev/null | grep -qE '^[1-4]' && return 0; sleep 1; done
  return 1
}

# ---- paired devices: name|addresses (comma list, tried in order)|ssh port|user|AURORA dir there|hub port|Tailscale name or 100.x IP
paired_names() { [ -f "$PAIRED" ] && grep -Ev '^\s*(#|$)' "$PAIRED" | cut -d'|' -f1; }
paired_field() { grep -E "^$1\|" "$PAIRED" | head -1 | cut -d'|' -f"$2"; }
ssh_opts() {  # ssh_opts NAME PORT
  echo "-i $AURORA_SSH_KEY -o IdentitiesOnly=yes -o UserKnownHostsFile=$KNOWN -o StrictHostKeyChecking=yes -o HostKeyAlias=$1 -o ConnectTimeout=6 -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -p $2"
}
# reach NAME -> prints the first address of that device that accepts our key right now (LAN, phone-link, Tailscale)
reach() {
  local name="$1" port addrs a
  port="$(paired_field "$name" 3)"; addrs="$(paired_field "$name" 2)"
  for a in ${addrs//,/ }; do
    # shellcheck disable=SC2046
    if ssh $(ssh_opts "$name" "$port") -o BatchMode=yes "$(paired_field "$name" 4)@$a" true 2>/dev/null; then echo "$a"; return 0; fi
  done
  return 1
}