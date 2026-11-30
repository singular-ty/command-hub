#!/usr/bin/env bash
# deploy-all.sh - check + update every Command Hub node on this machine, then log it.
# Usage: bash scripts/deploy-all.sh [IMAGE_TAG]   (default: newest command-hub:candidate-*)
# Safe: never touches volumes, .env.local, Ollama models, or other containers' data.
set -uo pipefail
HUB_DIR="${HUB_DIR:-$HOME/command-hub}"
ENGINES_DIR="${ENGINES_DIR:-$HOME/singular-ty-engines}"
LOG="$HOME/DEPLOY_LOG.txt"
STAMP=$(date +%Y%m%d-%H%M)
ok(){ printf '  [ok]   %s\n' "$*"; }; warn(){ printf '  [warn] %s\n' "$*"; }; bad(){ printf '  [FAIL] %s\n' "$*"; }

echo "== 1. engines repo"
if [ -d "$ENGINES_DIR/.git" ]; then
  if git -C "$ENGINES_DIR" pull --ff-only -q; then ok "singular-ty-engines @ $(git -C "$ENGINES_DIR" log -1 --format=%h)"; else warn "engines pull failed (local changes?) - left as is"; fi
else warn "no $ENGINES_DIR"; fi

echo "== 2. hub repo"
git -C "$HUB_DIR" fetch --all --prune -q && ok "fetched" || warn "fetch failed"
ok "checkout: $(git -C "$HUB_DIR" rev-parse --abbrev-ref HEAD) @ $(git -C "$HUB_DIR" log -1 --format=%h)"
[ -f "$HUB_DIR/.env.local" ] && ok ".env.local present (not modified)" || bad ".env.local missing"
for k in HUB_API_TOKEN HUB_APPROVER_TOKEN; do grep -q "^$k=" "$HUB_DIR/.env.local" 2>/dev/null && ok "$k set" || warn "$k missing - run scripts/setup-tokens.sh"; done

echo "== 3. hub image"
IMG="${1:-}"
if [ -z "$IMG" ]; then IMG=$(docker images --format '{{.CreatedAt}}|{{.Repository}}:{{.Tag}}' | grep '|command-hub:candidate-' | sort -r | head -1 | cut -d'|' -f2); fi
case "$IMG" in *:*) ;; ?*) IMG="command-hub:$IMG";; esac
if [ -z "$IMG" ] || ! docker image inspect "$IMG" >/dev/null 2>&1; then bad "image '$IMG' not found"; exit 1; fi
CUR=$(docker image inspect command-hub:latest --format '{{.Id}}' 2>/dev/null); NEW=$(docker image inspect "$IMG" --format '{{.Id}}')
if [ "$CUR" = "$NEW" ]; then ok "live already on $IMG - just restarting checks"; else
  docker image tag command-hub:latest "command-hub:rollback-$STAMP" && ok "rollback saved: command-hub:rollback-$STAMP"
  docker image tag "$IMG" command-hub:latest && ok "latest -> $IMG"
  (cd "$HUB_DIR" && docker compose up -d --no-build command-hub) >/dev/null 2>&1 && ok "command-hub restarted" || bad "compose up failed"
fi

echo "== 4. hub health"
code=000; for i in $(seq 1 45); do code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3100/ || echo 000); [ "$code" = 200 ] && break; sleep 2; done
if [ "$code" = 200 ]; then ok "hub :3100 http 200"; else
  bad "hub not healthy (http $code) - rolling back"
  if [ "$CUR" != "$NEW" ]; then docker image tag "command-hub:rollback-$STAMP" command-hub:latest; (cd "$HUB_DIR" && docker compose up -d --no-build command-hub) >/dev/null 2>&1; fi
  echo "$(date '+%F %T') ROLLED BACK from $IMG" >> "$LOG"; exit 1
fi

echo "== 5. other nodes"
for c in open-webui searxng ghostlight-vault; do
  st=$(docker inspect -f '{{.State.Status}}' "$c" 2>/dev/null || echo missing)
  if [ "$st" = running ]; then ok "$c running"; elif [ "$st" = missing ]; then warn "$c not installed"; else docker start "$c" >/dev/null && ok "$c was $st - started" || bad "$c failed to start"; fi
done
for u in http://127.0.0.1:11434/api/tags http://host.docker.internal:11434/api/tags; do
  n=$(curl -s -m 3 "$u" | grep -o '"name"' | wc -l); [ "$n" -gt 0 ] && { ok "ollama up ($n models)"; break; }
done
[ "${n:-0}" -gt 0 ] || warn "ollama not reachable from WSL (hub may still reach it via host.docker.internal)"

echo "== 6. log"
echo "$(date '+%F %T') deployed $IMG ($(echo "$NEW" | cut -c8-19)) engines $(git -C "$ENGINES_DIR" log -1 --format=%h 2>/dev/null)" | tee -a "$LOG"