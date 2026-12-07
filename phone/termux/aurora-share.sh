#!/data/data/com.termux/files/usr/bin/bash
# AURORA "Share nearby": hand the LOCKED zip to a device on the same Wi-Fi (or on this phone's hotspot).
# Shows a QR code + link. The link works for one download or 10 minutes. The zip stays AES-256 locked;
# the other device still needs the zip password (and then your AURORA passphrase) to use it.
. "$HOME/.aurora-phone/bin/aurora-common.sh"
have node || fail "needs nodejs-lts (pkg install nodejs-lts)"
z="$(latest_zip)"; [ -n "$z" ] || z="$(ls -1t "$ZIP_DIR"/AURORA-*enc*.zip 2>/dev/null | head -1)"
[ -n "$z" ] || fail "no AURORA zip in $ZIP_DIR"
ip="$(wifi_ip)"; [ -n "$ip" ] || fail "no Wi-Fi or hotspot address. Join the same Wi-Fi as the other device, or turn on this phone's hotspot and join it."
sha="$(zip_sha "$z")"
uf="$(mktemp)"; log="$LOG/share.log"
node "$AP/bin/aurora-share-server.mjs" --file "$z" --host "$ip" --minutes "${AURORA_SHARE_MINUTES:-10}" --sha "$sha" --extra "$AP/receivers" --urlfile "$uf" > "$log" 2>&1 &
pid=$!
for _ in $(seq 1 20); do [ -s "$uf" ] && break; sleep 0.3; done
url="$(cat "$uf")"; rm -f "$uf"; [ -n "$url" ] || { cat "$log"; fail "share server did not start"; }
base="${url%/*}"
clear
say "Share nearby: $(basename "$z")  ($(du -h "$z" | cut -f1))"
echo
have qrencode && qrencode -t ANSIUTF8 -m 1 "$url"
echo
echo "  Link (one download, 10 minutes):"
echo "  $url"
echo
echo "  sha256 (the other device checks this): $sha"
echo
echo "  On a Windows PC (PowerShell), on the same Wi-Fi:"
echo "    iwr $base/aurora-receive.ps1 -OutFile aurora-receive.ps1; powershell -ExecutionPolicy Bypass -File .\\aurora-receive.ps1 -Url '$url' -Sha256 $sha"
echo "  On Linux / Mac:"
echo "    curl -fsSLO $base/aurora-receive.sh && bash aurora-receive.sh '$url' $sha"
echo
say "waiting... (Ctrl+C to stop sharing now)"
trap 'kill $pid 2>/dev/null' INT TERM
tail -n +3 -f "$log" --pid=$pid 2>/dev/null
wait $pid 2>/dev/null
say "sharing stopped"; pause_exit 0