#!/usr/bin/env bash
# Package your changes for the hub operator as a git bundle (testers never push).
#   scripts/aurora/contrib-bundle.sh [BASE_REF]   (default base: the commit you received)
# Produces aurora-contrib-<handle>-<date>.bundle + .sha256. The operator verifies with
#   git bundle verify <file>  and fetches it into a review branch.
set -euo pipefail
BASE="${1:-$(git rev-list --max-parents=0 HEAD | tail -1)}"
HANDLE="${AURORA_HANDLE:-$(git config user.name | tr -cs 'A-Za-z0-9' '-' | sed 's/-$//')}"
[[ -n "$(git status --porcelain)" ]] && { echo "Commit your changes first (git status is not clean)."; exit 1; }
if git ls-files -z | xargs -0 grep -IlE '(BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[baprs]-)' 2>/dev/null | grep -q .; then
  echo "Possible secret in tracked files — refusing to bundle. Remove it and retry."; exit 1
fi
OUT="aurora-contrib-${HANDLE:-tester}-$(date +%Y%m%d-%H%M%S).bundle"
git bundle create "$OUT" "${BASE}..HEAD"
git bundle verify "$OUT" >/dev/null
sha256sum "$OUT" | tee "$OUT.sha256"
echo "Send $OUT and $OUT.sha256 to the operator."
