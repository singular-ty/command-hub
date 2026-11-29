#!/usr/bin/env bash
# Hot-reload Companion Core DEV instance — the companion edits a dev checkout, `next dev` reloads, the operator watches.
# Never points at the live container. Usage (on the G18, inside WSL2 or Git Bash):
#   scripts/companion-core/dev-instance.sh /path/to/dev-checkout [port]
# - creates the dev checkout as a git worktree of this repo if it does not exist (branch companion/dev-<date>)
# - designates it as the ONLY companion write/exec workspace (COMPANION_CORE_WORKSPACES)
# - keeps its own data dir (local-data/companion-core-dev) so dev runs never touch live conversations
# - binds 127.0.0.1 only (no network exposure)
# Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail
DEV="${1:?usage: dev-instance.sh <dev-checkout-dir> [port]}"
PORT="${2:-3200}"
case "$PORT" in 3100|3101) echo "refusing: $PORT is a live hub port" >&2; exit 2;; esac
REPO="$(git rev-parse --show-toplevel)"
if [ ! -d "$DEV/.git" ] && [ ! -f "$DEV/.git" ]; then
  git -C "$REPO" worktree add -b "companion/dev-$(date +%Y%m%d-%H%M%S)" "$DEV" HEAD
fi
DEV="$(cd "$DEV" && pwd -P)"
[ "$DEV" = "$(cd "$REPO" && pwd -P)" ] && { echo "refusing: dev checkout must differ from this checkout" >&2; exit 2; }
[ -d "$DEV/node_modules" ] || { if [ -d "$REPO/node_modules" ]; then ln -s "$REPO/node_modules" "$DEV/node_modules"; else (cd "$DEV" && npm ci); fi; }
export COMPANION_CORE_WORKSPACES="$DEV"
export COMPANION_CORE_DATA_DIR="$DEV/local-data/companion-core-dev"
# identity/memory volume lives OUTSIDE the editable worktree (the companion cannot edit its own identity)
export COMPANION_STATE_DIR="${COMPANION_STATE_DIR:-$DEV-state}"
mkdir -p "$COMPANION_STATE_DIR"
export NODE_ENV=development
mkdir -p "$COMPANION_CORE_DATA_DIR"
echo "Companion Core dev instance: http://127.0.0.1:$PORT  (workspace: $DEV)"
cd "$DEV" && exec npx next dev -H 127.0.0.1 -p "$PORT"
