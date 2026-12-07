#!/data/data/com.termux/files/usr/bin/bash
# AURORA phone installer (Termux). Run once:  bash ~/aurora/AURORA/phone/install-phone.sh
# Puts the launcher in ~/.aurora-phone, makes the home-screen shortcuts for Termux:Widget, makes this phone's SSH key,
# and pre-pairs the G18 laptop (FORTUNE). Safe to run again (it updates scripts, keeps your pairing and keys).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
AP="$HOME/.aurora-phone"
mkdir -p "$AP/bin" "$AP/receivers" "$AP/logs" "$HOME/.shortcuts/icons" "$HOME/.ssh"
chmod 700 "$AP" "$HOME/.ssh" "$HOME/.shortcuts"
cp "$HERE"/termux/*.sh "$HERE"/termux/*.mjs "$HERE"/termux/AURORA "$AP/bin/"
cp "$HERE"/laptop/aurora-target.sh "$AP/bin/"
cp "$HERE"/receivers/* "$AP/receivers/"
chmod 700 "$AP"/bin/*
# home-screen entries (Termux:Widget lists every file in ~/.shortcuts)
cp "$HERE/termux/AURORA" "$HOME/.shortcuts/AURORA"
mk() { printf '#!/data/data/com.termux/files/usr/bin/bash\nexec bash "$HOME/.aurora-phone/bin/%s" %s\n' "$2" "${3:-}" > "$HOME/.shortcuts/$1"; chmod 700 "$HOME/.shortcuts/$1"; }
mk "AURORA Run here" aurora-run-here.sh
mk "AURORA Deploy to laptop" aurora-deploy.sh
mk "AURORA Share nearby" aurora-share.sh
mk "AURORA Remote in" aurora-remote.sh
chmod 700 "$HOME/.shortcuts/AURORA"
for n in AURORA "AURORA Run here" "AURORA Deploy to laptop" "AURORA Share nearby" "AURORA Remote in"; do cp "$HERE/assets/aurora.png" "$HOME/.shortcuts/icons/$n.png"; done
# this phone's key (private part never leaves the phone)
[ -f "$HOME/.ssh/aurora_ed25519" ] || ssh-keygen -q -t ed25519 -N "" -C aurora-moto-phone -f "$HOME/.ssh/aurora_ed25519"
# pre-pair the G18 (FORTUNE) with its pinned host key (public, not a secret) if no pairing exists yet
[ -f "$AP/paired.conf" ] || cp "$HERE/termux/paired.conf.example" "$AP/paired.conf"
[ -f "$AP/known_hosts" ] || cp "$HERE/termux/known_hosts.example" "$AP/known_hosts"
chmod 600 "$AP/paired.conf" "$AP/known_hosts"
for p in nodejs-lts ollama libqrencode 7zip termux-api; do dpkg -s "$p" >/dev/null 2>&1 || missing="${missing:-} $p"; done
[ -n "${missing:-}" ] && echo "[AURORA] still missing packages:${missing}  ->  pkg install${missing}"
echo "[AURORA] installed. Add the widget to your home screen (README step 2). Phone public key (give it to a laptop to pair):"
cat "$HOME/.ssh/aurora_ed25519.pub"