#!/usr/bin/env bash
# setup-tokens.sh: one-click hub token setup for testers.
#
#   bash scripts/setup-tokens.sh                 create HUB_API_TOKEN / HUB_APPROVER_TOKEN if missing
#   bash scripts/setup-tokens.sh --copy api      copy HUB_API_TOKEN to the clipboard
#   bash scripts/setup-tokens.sh --copy approver copy HUB_APPROVER_TOKEN to the clipboard
#   bash scripts/setup-tokens.sh --rotate HUB_API_TOKEN [--yes]   regenerate one token (asks to confirm)
#   --env-file PATH   use another env file (default: <repo>/.env.local)
#
# Token values are NEVER printed. Each hub generates its own tokens; never share yours.
# Idempotent: existing tokens are left alone. .env.local is backed up before any change and kept at chmod 600.
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/.env.local"
COPY=""
ROTATE=""
ASSUME_YES=0
KEYS=(HUB_API_TOKEN HUB_APPROVER_TOKEN)

die() { echo "setup-tokens: $*" >&2; exit 1; }
usage() { sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

while [ $# -gt 0 ]; do
  case "$1" in
    --copy) [ $# -ge 2 ] || die "--copy needs api|approver"; COPY="$2"; shift 2 ;;
    --rotate) [ $# -ge 2 ] || die "--rotate needs a key name"; ROTATE="$2"; shift 2 ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    --env-file) [ $# -ge 2 ] || die "--env-file needs a path"; ENV_FILE="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument: $1 (try --help)" ;;
  esac
done

command -v openssl >/dev/null 2>&1 || die "openssl is required (apt install openssl)"

new_token() { openssl rand -hex 32; }

has_key() { [ -f "$ENV_FILE" ] && grep -Eq "^$1=.+" "$ENV_FILE"; }

get_value() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | tr -d '\r"'"'"; }

BACKED_UP=0
backup() {
  [ "$BACKED_UP" = 1 ] && return 0
  if [ -f "$ENV_FILE" ]; then
    local b
    b="$ENV_FILE.bak.$(date +%Y%m%d-%H%M%S)"
    cp -p "$ENV_FILE" "$b"
    chmod 600 "$b"
    echo "backup: $b"
  fi
  BACKED_UP=1
}

ensure_file() {
  if [ ! -f "$ENV_FILE" ]; then
    : > "$ENV_FILE"
    echo "created: $ENV_FILE"
  fi
  chmod 600 "$ENV_FILE"
}

append_key() {
  # make sure the file ends with a newline before appending
  if [ -s "$ENV_FILE" ] && [ "$(tail -c 1 "$ENV_FILE" | od -An -c | tr -d ' ')" != '\n' ]; then printf '\n' >> "$ENV_FILE"; fi
  printf '%s=%s\n' "$1" "$(new_token)" >> "$ENV_FILE"
}

copy_to_clipboard() {
  local key="$1" val tool=""
  has_key "$key" || die "$key is not set in $ENV_FILE yet; run this script without --copy first"
  if command -v clip.exe >/dev/null 2>&1; then tool="clip.exe"
  elif command -v wl-copy >/dev/null 2>&1; then tool="wl-copy"
  elif command -v xclip >/dev/null 2>&1; then tool="xclip -selection clipboard"
  elif command -v pbcopy >/dev/null 2>&1; then tool="pbcopy"
  fi
  if [ -z "$tool" ]; then
    echo "No clipboard tool found (clip.exe, wl-copy, xclip or pbcopy)."
    echo "Read it yourself, privately, with:  grep '^$key=' \"$ENV_FILE\" | cut -d= -f2-"
    return 0
  fi
  val="$(get_value "$key")"
  # shellcheck disable=SC2086
  printf '%s' "$val" | $tool
  echo "$key copied to the clipboard (value not shown)."
}

# --copy -----------------------------------------------------------------------------------------
if [ -n "$COPY" ]; then
  case "$COPY" in
    api) copy_to_clipboard HUB_API_TOKEN ;;
    approver) copy_to_clipboard HUB_APPROVER_TOKEN ;;
    *) die "--copy takes api or approver" ;;
  esac
  exit 0
fi

# --rotate ---------------------------------------------------------------------------------------
if [ -n "$ROTATE" ]; then
  case " ${KEYS[*]} " in *" $ROTATE "*) ;; *) die "--rotate only handles: ${KEYS[*]}" ;; esac
  if [ "$ASSUME_YES" != 1 ]; then
    printf 'Rotate %s? Every browser/app using the old value will get 401 until you paste the new one. [y/N] ' "$ROTATE"
    read -r ans || ans=""
    case "$ans" in y|Y|yes|YES) ;; *) echo "Not rotated."; exit 0 ;; esac
  fi
  ensure_file
  backup
  tmp="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
  grep -Ev "^$ROTATE=" "$ENV_FILE" > "$tmp" || true
  printf '%s=%s\n' "$ROTATE" "$(new_token)" >> "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
  echo "rotated: $ROTATE (new value written, not shown)"
else
  # default: create missing tokens --------------------------------------------------------------
  missing=()
  for k in "${KEYS[@]}"; do has_key "$k" || missing+=("$k"); done
  if [ "${#missing[@]}" -eq 0 ]; then
    [ -f "$ENV_FILE" ] && chmod 600 "$ENV_FILE"
    echo "ok: HUB_API_TOKEN and HUB_APPROVER_TOKEN already set in $ENV_FILE (nothing changed)"
  else
    ensure_file
    backup
    for k in "${missing[@]}"; do
      # drop an empty "KEY=" line so the new value is the only one
      if grep -Eq "^$k=$" "$ENV_FILE"; then
        tmp="$(mktemp "$ENV_FILE.tmp.XXXXXX")"
        grep -Ev "^$k=$" "$ENV_FILE" > "$tmp" || true
        chmod 600 "$tmp"
        mv "$tmp" "$ENV_FILE"
      fi
      append_key "$k"
      echo "added: $k (value not shown)"
    done
  fi
fi

if has_key HUB_API_TOKEN && has_key HUB_APPROVER_TOKEN && [ "$(get_value HUB_API_TOKEN)" = "$(get_value HUB_APPROVER_TOKEN)" ]; then
  echo "WARNING: HUB_API_TOKEN and HUB_APPROVER_TOKEN are identical; they must differ. Run --rotate HUB_APPROVER_TOKEN." >&2
fi

cat <<'NEXT'

Next steps
  1. Restart the hub so it reads the new values:
       docker compose up -d          (from the repo folder; add --build after code changes)
     If your hub is deployed with scripts/deploy.sh, use that instead.
  2. Copy the hub token:      bash scripts/setup-tokens.sh --copy api
     Open /companion, then Ops > settings, and paste it into the hub token field.
  3. Copy the approver token: bash scripts/setup-tokens.sh --copy approver
     Paste it only when an approver prompt appears (for example dev-operator approvals).

Never share your tokens with anyone. Each hub makes its own; nobody needs yours.
Docs: /docs/tokens
NEXT
