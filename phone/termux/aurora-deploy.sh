#!/data/data/com.termux/files/usr/bin/bash
# AURORA "Deploy to laptop" (also used by "Remote in").
#   aurora-deploy.sh [DEVICE] [--no-copy] [--port N]
# 1. picks a paired device (paired.conf) and finds an address that answers: Wi-Fi LAN, phone-link, or Tailscale
# 2. compares the zip on this phone with what the device has (sha256); copies + unpacks only if it is missing/older
# 3. starts AURORA there on 127.0.0.1:PORT (you type your AURORA passphrase into this screen)
# 4. opens an SSH tunnel so http://localhost:PORT on this phone shows the device's hub. Nothing is exposed on the network.
. "$HOME/.aurora-phone/bin/aurora-common.sh"
dev=""; copy=1; port=""
while [ $# -gt 0 ]; do case "$1" in --no-copy) copy=0;; --port) port="$2"; shift;; *) dev="$1";; esac; shift; done
[ -f "$PAIRED" ] && [ -n "$(paired_names)" ] || fail "no paired devices yet: choose 'Pair a new device' in the AURORA menu first"
[ -f "$AURORA_SSH_KEY" ] || fail "no SSH key at $AURORA_SSH_KEY (run the AURORA phone installer, or Pair a new device)"
if [ -z "$dev" ]; then
  mapfile -t names < <(paired_names)
  if [ "${#names[@]}" -eq 1 ]; then dev="${names[0]}"; else dev="$(ask_choice "Which device?" "${names[@]}")" || fail "no device chosen"; fi
fi
user="$(paired_field "$dev" 4)"; sport="$(paired_field "$dev" 3)"; adir="$(paired_field "$dev" 5)"; port="${port:-$(paired_field "$dev" 6)}"; port="${port:-3310}"
say "looking for $dev ..."
addr="$(reach "$dev")" || fail "$dev is not reachable. Same Wi-Fi? Laptop awake? SSH door on (aurora-sshd.sh start)? Tailscale on?"
say "found $dev at $addr"
# shellcheck disable=SC2206
O=($(ssh_opts "$dev" "$sport")); T="$user@$addr"
# send the small target helper every time (it is plain script, no secrets)
ssh "${O[@]}" "$T" 'mkdir -p ~/.aurora-phone-target; f=~/.aurora-phone-target/aurora-target.sh; if [ -L "$f" ]; then cat >/dev/null; else cat > "$f"; chmod 700 "$f"; fi' < "$AP/bin/aurora-target.sh" || fail "could not reach $dev over SSH"
info="$(ssh "${O[@]}" "$T" "bash ~/.aurora-phone-target/aurora-target.sh info '$adir'")" || fail "could not read $dev status"
get() { echo "$info" | sed -n "s/^$1=//p"; }
say "$dev: app=$(get HAS_APP) full_build=$(get FULL_BUILD) local_ai=$(get HAS_LOCAL_AI) free=$(get FREE_GB) GB"
if [ "$copy" = 1 ]; then
  z="$(latest_zip)"
  if [ "$(get FULL_BUILD)" = 1 ]; then say "$dev already has the full AURORA build: nothing to copy"
  elif [ -z "$z" ]; then [ "$(get HAS_APP)" = 1 ] || fail "$dev has no AURORA and this phone has no zip in $ZIP_DIR"; warn "no zip on the phone; using what $dev already has"
  else
    sha="$(zip_sha "$z")"
    if [ "$(get ZIP_SHA)" = "$sha" ]; then say "$dev already has this exact version (sha256 match)"
    else
      say "copying $(basename "$z") to $dev ($(du -h "$z" | cut -f1)) ..."
      inc="$(dirname "$adir")/AURORA-incoming.zip"
      scp -q -i "$AURORA_SSH_KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KNOWN" -o StrictHostKeyChecking=yes -o HostKeyAlias="$dev" -P "$sport" "$z" "$T:$inc" || fail "copy failed"
      rsha="$(ssh "${O[@]}" "$T" "sha256sum '$inc' | cut -d' ' -f1")"
      [ "$rsha" = "$sha" ] || fail "copy damaged (sha256 mismatch); try again"
      say "copy verified (sha256 $sha)"
      ssh -t "${O[@]}" "$T" "bash ~/.aurora-phone-target/aurora-target.sh unpack '$inc' '$adir' && rm -f '$inc'" || fail "unpack on $dev failed"
    fi
  fi
fi
lport="${AURORA_LOCAL_PORT:-$port}"   # same number on both ends keeps the hub's own redirects working
port_free "$lport" || fail "port $lport is already used on this phone; stop it or choose another port"
say "starting AURORA on $dev and opening a private tunnel to it (localhost:$port on this phone)."
say "type your AURORA passphrase when asked. Ctrl+C or closing this screen stops AURORA on $dev."
dl="$LOG/deploy-$dev.log"; : > "$dl"
# open the browser once the remote launcher prints READY (no polling through the tunnel)
( for _ in $(seq 1 600); do grep -q "READY http" "$dl" 2>/dev/null && { sleep 1; say "hub is up: opening http://localhost:$lport"; open_url "http://localhost:$lport"; break; }; sleep 1; done ) &
ssh -t "${O[@]}" -o ExitOnForwardFailure=yes -o LogLevel=ERROR -L "127.0.0.1:$lport:127.0.0.1:$port" "$T" "bash ~/.aurora-phone-target/aurora-target.sh start '$adir' '$port'" | tee -a "$dl"
say "tunnel closed"; pause_exit 0