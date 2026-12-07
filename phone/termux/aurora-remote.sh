#!/data/data/com.termux/files/usr/bin/bash
# AURORA "Remote in": reach AURORA on a paired device from anywhere, over Tailscale only (private WireGuard mesh).
# Same as Deploy but never copies, and only uses the device's Tailscale address (100.x.y.z or its MagicDNS name).
. "$HOME/.aurora-phone/bin/aurora-common.sh"
have tailscale 2>/dev/null || true
mapfile -t names < <(paired_names)
[ "${#names[@]}" -gt 0 ] || fail "no paired devices yet (Pair a new device first)"
dev="${1:-}"; [ -n "$dev" ] || { if [ "${#names[@]}" -eq 1 ]; then dev="${names[0]}"; else dev="$(ask_choice "Remote in to which device?" "${names[@]}")" || fail "no device"; fi; }
ts="$(paired_field "$dev" 7)"
[ -n "$ts" ] || fail "$dev has no Tailscale address saved yet. Pair it again and fill in its Tailscale name (see README step T)."
say "Remote in uses Tailscale. Make sure the Tailscale app on this phone shows Connected."
# temporarily use only the Tailscale address for this run
tmp="$(mktemp)"; awk -F'|' -v d="$dev" -v t="$ts" 'BEGIN{OFS="|"} $1==d{$2=t} {print}' "$PAIRED" > "$tmp"
AURORA_PAIRED="$tmp" exec bash "$AP/bin/aurora-deploy.sh" "$dev" --no-copy --port "${AURORA_REMOTE_PORT:-3300}"