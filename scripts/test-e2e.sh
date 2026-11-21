#!/usr/bin/env bash
# Start a private hub on a dedicated port, run headless Playwright Chromium e2e
# against live local Ollama, then stop the hub. Never prints the token value.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

OLLAMA_HOST="${OLLAMA_HOST:-127.0.0.1:11434}"
E2E_PORT="${E2E_PORT:-3100}"
export OLLAMA_HOST
export OLLAMA_MODELS="${OLLAMA_MODELS:-/workspace/tools/ollama/models}"
export NEXT_TELEMETRY_DISABLED=1
export E2E_BASE_URL="${E2E_BASE_URL:-http://127.0.0.1:${E2E_PORT}}"

if ! curl -sf --max-time 3 "http://${OLLAMA_HOST}/api/tags" >/dev/null; then
  echo "e2e: local Ollama is not reachable at http://${OLLAMA_HOST}. Start it first." >&2
  exit 1
fi
# Load a small local text model so the first NEX turn is not stuck on a cold load.
echo "e2e: pre-warming local Ollama text model"
curl -sS --max-time 90 "http://${OLLAMA_HOST}/api/chat"   -d '{"model":"qwen2.5:0.5b","messages":[{"role":"user","content":"ping"}],"stream":false}'   >/dev/null || echo "e2e: pre-warm request did not complete; NEX test will still try the live model."

if [[ -z "${HUB_API_TOKEN:-}" ]]; then
  HUB_API_TOKEN="$(openssl rand -hex 24)"
  export HUB_API_TOKEN
  echo "e2e: generated a one-shot HUB_API_TOKEN for this run (value not printed)."
else
  echo "e2e: using HUB_API_TOKEN from the environment (length ${#HUB_API_TOKEN})."
fi

# Keep logs, datasets, Playwright output, and screenshots outside the Next
# tree. next dev watches the project; writing test-results/e2e-hub.log into
# the tree caused a compile loop (HMR remounts reset form state and snapshots).
SCRATCH="${E2E_SCRATCH_DIR:-/tmp/hub-e2e-scratch}"
mkdir -p "${SCRATCH}"
DATA_ROOT="${E2E_DATA_DIR:-${SCRATCH}/e2e-data}"
mkdir -p "${DATA_ROOT}/fabric" "${DATA_ROOT}/nex" "${DATA_ROOT}/brain" "${DATA_ROOT}/bus" "${DATA_ROOT}/glyphsnap" "${DATA_ROOT}/sigil-channel"
export COMPUTE_FABRIC_DATA_DIR="${DATA_ROOT}/fabric"
export NEX_DATA_DIR="${DATA_ROOT}/nex"
export BRAIN_DATA_DIR="${DATA_ROOT}/brain"
export S3V3N_TEAM_BUS_DIR="${DATA_ROOT}/bus"
export GLYPHSNAP_DATA_DIR="${DATA_ROOT}/glyphsnap"
# Isolated sigil-channel identities/replay windows — never the operator's real keys.
export SIGIL_CHANNEL_DATA_DIR="${DATA_ROOT}/sigil-channel"
rm -rf "${GLYPHSNAP_DATA_DIR}"
mkdir -p "${GLYPHSNAP_DATA_DIR}"
export E2E_SCREENSHOT_DIR="${E2E_SCREENSHOT_DIR:-${SCRATCH}/screenshots}"
export E2E_PLAYWRIGHT_OUTPUT="${E2E_PLAYWRIGHT_OUTPUT:-${SCRATCH}/playwright-output}"
export E2E_PLAYWRIGHT_REPORT="${E2E_PLAYWRIGHT_REPORT:-${SCRATCH}/playwright-report}"
mkdir -p "${E2E_SCREENSHOT_DIR}" "${E2E_PLAYWRIGHT_OUTPUT}" "${E2E_PLAYWRIGHT_REPORT}"
# Isolated identify/train engines — never the operator capture dataset.
export SYMTRAIN_ENGINES_DIR="${SYMTRAIN_ENGINES_DIR:-/workspace/symtrain-real}"
export SYMTRAIN_PYTHON="${SYMTRAIN_PYTHON:-/workspace/symtrain-venv/bin/python}"

# Do not reuse an unrelated hub (a different tree is often already on :3000).
if curl -sf --max-time 1 "${E2E_BASE_URL}/api/sigpod" >/dev/null 2>&1; then
  if [[ "${E2E_REUSE_SERVER:-}" == "1" ]]; then
    echo "e2e: reusing server at ${E2E_BASE_URL}"
    exec npx playwright test "$@"
  fi
  echo "e2e: ${E2E_BASE_URL} is already taken. Set E2E_PORT to a free port or E2E_REUSE_SERVER=1 if it is this branch's hub with the same token." >&2
  exit 1
fi

LOG="${E2E_HUB_LOG:-${SCRATCH}/e2e-hub.log}"
HUB_PID=""
cleanup() {
  if [[ -n "${HUB_PID}" ]]; then
    pkill -P "${HUB_PID}" 2>/dev/null || true
    kill "${HUB_PID}" 2>/dev/null || true
    wait "${HUB_PID}" 2>/dev/null || true
  fi
  if command -v fuser >/dev/null; then
    fuser -k "${E2E_PORT}/tcp" 2>/dev/null || true
  fi
}
trap cleanup EXIT

echo "e2e: starting hub at ${E2E_BASE_URL} (cwd=${ROOT})"
npx next dev -H 127.0.0.1 -p "${E2E_PORT}" >"${LOG}" 2>&1 &
HUB_PID=$!

ok=0
for i in $(seq 1 90); do
  if ! kill -0 "${HUB_PID}" 2>/dev/null; then
    echo "e2e: hub process exited early. Last 80 lines of ${LOG}:" >&2
    tail -n 80 "${LOG}" >&2 || true
    exit 1
  fi
  if curl -sf --max-time 2 "${E2E_BASE_URL}/api/sigpod" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 2
done
if [[ "${ok}" != "1" ]]; then
  echo "e2e: hub did not become ready within 180s. Last 80 lines of ${LOG}:" >&2
  tail -n 80 "${LOG}" >&2 || true
  exit 1
fi
echo "e2e: hub is up."
for path in /sigpod /signalframe/compute /nex /brain /shdl /glyphsnap /sigil-channel /api/sigpod /api/nex; do
  curl -sf --max-time 30 "${E2E_BASE_URL}${path}" >/dev/null || true
done

npx playwright test "$@"
echo "e2e: finished. Screenshots under ${E2E_SCREENSHOT_DIR} (not in the repo tree)."
