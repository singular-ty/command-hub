#!/usr/bin/env bash
# Install iKy (kennbroorg/iKy, GPL-3.0) for the Command Hub — OUT of the hub tree, at a pinned commit.
#
#   scripts/iky/install-iky.sh [--docker | --native] [--dir DIR] [--check]
#
#   --docker  (default) clone + verify + prepare apikeys.json/cookies for docker-compose.iky.yml
#   --native  also create a Python 3.12 venv in DIR/.venv-iky and install iKy's requirements.txt
#             (for scripts/iky/iky-native.sh; needs redis-server on PATH)
#   --dir     checkout location (default $IKY_SRC_DIR or ~/.local/share/command-hub/iky)
#   --check   report what is installed and exit (no network, no changes)
#
# The hub repo never contains iKy source. The checkout is refused if HEAD != the pinned commit.
# iKy's API keys live only in DIR/backend/factories/apikeys.json (git-ignored upstream, chmod 600).
#
# Exit codes: 0 ok · 2 usage · 3 git/clone problem · 4 pinned commit mismatch · 5 python/venv problem
#
# Hub integration: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail

IKY_REPO_URL="https://github.com/kennbroorg/iKy.git"
IKY_PIN="f223ad5114eb05c821531ba34042e23d941db735"
MODE="docker"
CHECK=0
DIR="${IKY_SRC_DIR:-${HOME}/.local/share/command-hub/iky}"
HUB_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

die() { local code="$1"; shift; echo "install-iky: FAILED: $*" >&2; exit "$code"; }
note() { echo "install-iky: $*" >&2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --docker) MODE="docker" ;;
    --native) MODE="native" ;;
    --check) CHECK=1 ;;
    --dir) [ $# -ge 2 ] || die 2 "--dir needs a value"; DIR="$2"; shift ;;
    -h|--help) sed -n '2,17p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) die 2 "unknown argument: $1" ;;
  esac
  shift
done

# Never install inside the hub repo (GPL-3.0 source must not be committed into the Apache-2.0 tree).
case "$(cd "$(dirname "$DIR")" 2>/dev/null && pwd)/$(basename "$DIR")/" in
  "$HUB_ROOT"/*) die 2 "refusing --dir inside the hub repo ($HUB_ROOT). Use a path outside it." ;;
esac

if [ "$CHECK" = 1 ]; then
  if [ -d "$DIR/.git" ]; then
    head="$(git -C "$DIR" rev-parse HEAD 2>/dev/null || echo '?')"
    note "checkout: $DIR  HEAD=$head  pinned=$IKY_PIN  $([ "$head" = "$IKY_PIN" ] && echo MATCH || echo MISMATCH)"
    [ -f "$DIR/backend/factories/apikeys.json" ] && note "apikeys.json: present (values not shown)" || note "apikeys.json: missing"
    [ -x "$DIR/.venv-iky/bin/uvicorn" ] && note "native venv: $DIR/.venv-iky" || note "native venv: not installed"
  else
    note "not installed at $DIR"
  fi
  exit 0
fi

command -v git >/dev/null || die 3 "git not found"

if [ ! -d "$DIR/.git" ]; then
  mkdir -p "$(dirname "$DIR")"
  note "cloning $IKY_REPO_URL -> $DIR"
  git clone --quiet "$IKY_REPO_URL" "$DIR" || die 3 "clone failed"
fi

origin="$(git -C "$DIR" remote get-url origin 2>/dev/null || true)"
case "$origin" in
  https://github.com/kennbroorg/iKy|https://github.com/kennbroorg/iKy.git|git@github.com:kennbroorg/iKy.git) ;;
  *) die 3 "$DIR has origin '$origin', expected $IKY_REPO_URL" ;;
esac

if ! git -C "$DIR" cat-file -e "${IKY_PIN}^{commit}" 2>/dev/null; then
  note "fetching pinned commit"
  git -C "$DIR" fetch --quiet origin || die 3 "fetch failed"
fi
git -C "$DIR" cat-file -e "${IKY_PIN}^{commit}" 2>/dev/null || die 4 "pinned commit $IKY_PIN not found upstream"
if [ -n "$(git -C "$DIR" status --porcelain --untracked-files=no)" ]; then
  die 4 "$DIR has local modifications to tracked files; refusing to switch commits (inspect with git -C '$DIR' status)"
fi
git -C "$DIR" -c advice.detachedHead=false checkout --quiet "$IKY_PIN" || die 4 "checkout of $IKY_PIN failed"
head="$(git -C "$DIR" rev-parse HEAD)"
[ "$head" = "$IKY_PIN" ] || die 4 "HEAD is $head, expected $IKY_PIN"
note "iKy at pinned commit $head"

# Key store: created from iKy's own default template, never from the hub. Docker must see a FILE.
keys="$DIR/backend/factories/apikeys.json"
if [ ! -f "$keys" ]; then
  [ -f "$DIR/backend/factories/apikeys_default.json" ] || die 3 "apikeys_default.json missing in checkout"
  ( umask 077; cp "$DIR/backend/factories/apikeys_default.json" "$keys" )
  note "created $keys from iKy's apikeys_default.json"
fi
chmod 600 "$keys" 2>/dev/null || true
git -C "$DIR" check-ignore -q "$keys" || note "WARNING: $keys is not git-ignored in the iKy checkout"
mkdir -p "$DIR/backend/cookies"

if [ "$MODE" = "native" ]; then
  venv="$DIR/.venv-iky"
  if [ ! -x "$venv/bin/uvicorn" ]; then
    if command -v uv >/dev/null; then
      uv venv -q -p 3.12 "$venv" || die 5 "uv venv failed"
      VIRTUAL_ENV="$venv" uv pip install -q -r "$DIR/requirements.txt" || die 5 "uv pip install failed"
    else
      py="$(command -v python3.12 || true)"
      [ -n "$py" ] || die 5 "need python3.12 (or uv) for iKy's requirements"
      "$py" -m venv "$venv" || die 5 "venv failed"
      "$venv/bin/pip" install -q -r "$DIR/requirements.txt" || die 5 "pip install failed"
    fi
  fi
  "$venv/bin/python" -c 'import celery, fastapi, uvicorn' || die 5 "venv is missing celery/fastapi/uvicorn"
  command -v redis-server >/dev/null || note "WARNING: redis-server not on PATH; iky-native.sh will refuse to start"
  note "native venv ready: $venv"
fi

cat >&2 <<DONE
install-iky: done ($MODE)
install-iky:   IKY_SRC_DIR=$DIR
install-iky:   docker:  IKY_SRC_DIR=$DIR scripts/hub-up.sh
install-iky:   native:  IKY_SRC_DIR=$DIR scripts/iky/iky-native.sh start   (hub-start.sh does this unless --no-iky)
install-iky:   keys:    edit $keys (never the hub repo)
DONE
