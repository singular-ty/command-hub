#!/data/data/com.termux/files/usr/bin/bash
# AURORA "Pair a new device" (one time per laptop/PC). Saves it in ~/.aurora-phone/paired.conf and pins its SSH host key.
. "$HOME/.aurora-phone/bin/aurora-common.sh"
[ -f "$AURORA_SSH_KEY" ] || { say "making this phone's AURORA key (stays on the phone)"; ssh-keygen -q -t ed25519 -N "" -C "aurora-$(getprop ro.product.model 2>/dev/null | tr ' ' '-')" -f "$AURORA_SSH_KEY"; }
say "Step 1. On the laptop, open Ubuntu (WSL) and run these two lines (copy them exactly):"
echo
echo "   bash ~/aurora-portable/phone/laptop/aurora-sshd.sh start"
echo "   bash ~/aurora-portable/phone/laptop/aurora-sshd.sh pair \"$(cat "$AURORA_SSH_KEY.pub")\""
echo
have termux-clipboard-set && { cat "$AURORA_SSH_KEY.pub" | termux-clipboard-set; say "(this phone's public key is also on the clipboard; it is not a secret)"; }
printf 'Press Enter when the laptop says "paired". '; read -r _
printf 'Step 2. A short name for this device (no spaces, e.g. g18): '; read -r name
[[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || fail "name must be letters/numbers/-/_"
printf 'Step 3. Its Wi-Fi address (the laptop prints it with "status", e.g. 192.168.4.32): '; read -r ip
printf 'Step 4. Its Tailscale name or 100.x address (Enter to skip for now): '; read -r ts
printf 'SSH port [22022]: '; read -r sport; sport="${sport:-22022}"
printf 'User name on it [s3v3n]: '; read -r user; user="${user:-s3v3n}"
printf 'AURORA folder on it [/mnt/c/Users/FAVIENTES_5b2iczz/AURORA-portable-staging/AURORA]: '; read -r adir
adir="${adir:-/mnt/c/Users/FAVIENTES_5b2iczz/AURORA-portable-staging/AURORA}"
addrs="$ip"; [ -n "$ts" ] && addrs="$addrs,$ts"; addrs="$addrs,127.0.0.1"
say "Step 5. Checking the device's identity (host key fingerprint):"
hk="$(ssh-keyscan -T 6 -t ed25519 -p "$sport" "$ip" 2>/dev/null | grep -v '^#' | head -1)"
[ -n "$hk" ] || hk="$(ssh-keyscan -T 6 -t ed25519 -p "$sport" 127.0.0.1 2>/dev/null | grep -v '^#' | head -1)"
[ -n "$hk" ] || fail "no answer from $ip:$sport (is the SSH door on? see README 'If something fails')"
ssh-keygen -lf <(echo "$hk")

echo "   Compare with the 'host key fingerprint' line the laptop printed. They must be the same."
ask_yes "Same fingerprint?" || fail "not paired (fingerprint not confirmed)"
grep -v "^$name " "$KNOWN" 2>/dev/null > "$KNOWN.tmp" || true
echo "$name $(echo "$hk" | cut -d' ' -f2-)" >> "$KNOWN.tmp"; mv "$KNOWN.tmp" "$KNOWN"; chmod 600 "$KNOWN"
touch "$PAIRED"; grep -v "^$name|" "$PAIRED" > "$PAIRED.tmp" || true
echo "$name|$addrs|$sport|$user|$adir|3310|$ts" >> "$PAIRED.tmp"; mv "$PAIRED.tmp" "$PAIRED"; chmod 600 "$PAIRED"
if addr="$(reach "$name")"; then say "paired and tested: $name answers at $addr with this phone's key"; else warn "saved, but the key login did not work yet (did the laptop say 'paired'?)"; fi
pause_exit 0