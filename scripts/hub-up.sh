#!/usr/bin/env bash
# Command Hub docker launcher — brings up the hub WITH the iKy OSINT backend by default.
#
#   scripts/hub-up.sh [--no-iky] [--no-build] [--tor] [--check] [-- extra docker compose up args]
#
#   (default)   install iKy at the pinned commit if missing (scripts/iky/install-iky.sh, out of tree),
#               then: docker compose -f docker-compose.yml -f docker-compose.iky.yml up -d --build
#   --no-iky    opt out (or HUB_WITH_IKY=0): base docker-compose.yml only, iKy untouched
#   --no-build  skip --build
#   --tor       also start iKy's optional tor SOCKS sidecar (profile iky-tor, darkweb module only)
#   --check     print the resolved plan + validated compose config summary and exit (no changes)
#
# Never touches .env.local or OLLAMA_* settings. Everything publishes on 127.0.0.1 only.
# iKy running != lookups allowed: dispatch still needs IKY_OSINT_ENABLED=1 + scope + attestation.
#
# Hub integration: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WITH_IKY="${HUB_WITH_IKY:-1}"
BUILD=1
TOR=0
CHECK=0
EXTRA=()

die() { local code="$1"; shift; echo "hub-up: FAILED: $*" >&2; exit "$code"; }
note() { echo "hub-up: $*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --no-iky) WITH_IKY=0 ;;
    --no-build) BUILD=0 ;;
    --tor) TOR=1 ;;
    --check) CHECK=1 ;;
    --) shift; EXTRA=("$@"); break ;;
    -h|--help) sed -n '2,15p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) die 2 "unknown argument: $1" ;;
  esac
  shift
done
case "$WITH_IKY" in 0|false|no|off) WITH_IKY=0 ;; *) WITH_IKY=1 ;; esac

cd "$ROOT"
command -v docker >/dev/null || die 3 "docker not found"
docker compose version >/dev/null 2>&1 || die 3 "docker compose v2 not available"

FILES=(-f docker-compose.yml)
if [ "$WITH_IKY" = 1 ]; then
  export IKY_SRC_DIR="${IKY_SRC_DIR:-${HOME}/.local/share/command-hub/iky}"
  if [ "$CHECK" = 1 ]; then
    bash scripts/iky/install-iky.sh --check --dir "$IKY_SRC_DIR"
  else
    bash scripts/iky/install-iky.sh --docker --dir "$IKY_SRC_DIR"
  fi
  FILES+=(-f docker-compose.iky.yml)
  [ "$TOR" = 1 ] && FILES+=(--profile iky-tor)
fi

UP=(up -d)
[ "$BUILD" = 1 ] && UP+=(--build)

note "with iKy: $([ "$WITH_IKY" = 1 ] && echo "yes (IKY_SRC_DIR=$IKY_SRC_DIR)" || echo "no (--no-iky)")"
note "command: docker compose ${FILES[*]} ${UP[*]} ${EXTRA[*]:-}"

if [ "$CHECK" = 1 ]; then
  if [ "$WITH_IKY" = 1 ] && [ ! -f "$IKY_SRC_DIR/backend/factories/apikeys.json" ]; then
    note "check: iKy not installed yet; the real run installs it first (compose config needs the checkout)"
    exit 0
  fi
  docker compose "${FILES[@]}" config --services | sed 's/^/hub-up: service: /' >&2
  docker compose "${FILES[@]}" config | grep -E 'host_ip|published|IKY_API_URL' | sed 's/^ */hub-up:   /' >&2
  note "check ok (not starting)"
  exit 0
fi

docker compose "${FILES[@]}" "${UP[@]}" "${EXTRA[@]}"
note "hub: http://127.0.0.1:3100"
[ "$WITH_IKY" = 1 ] && note "iKy API: http://127.0.0.1:5000 (hub reaches it as http://iky-backend:5000). Status: GET /api/offsec/iky?op=status with the hub token."
exit 0
