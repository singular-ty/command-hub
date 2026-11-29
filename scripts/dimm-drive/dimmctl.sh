#!/usr/bin/env bash
# dimmctl.sh — DIMM Drive control (vendored into command-hub from singular-ty-engines 2026-11-29;
#   changes: real /dev/shm size + DIMM_HARD_CAP_GB instead of a fixed 4 GB / 7.9 Gi)
# (ADD-ONLY RAM disk for local AI speed)
# Prefer no-root: quota dir under /dev/shm/singular-dimm
# Optional: tmpfs mount at /workspace/dimm-drive/mnt (needs CAP_SYS_ADMIN/sudo)
# HOLD_VYRNA_UNSYNC · no secrets · never thin Ghostlight
set -euo pipefail

DIMM_ROOT="${DIMM_ROOT:-/workspace/dimm-drive}"
CONFIG_JSON="${DIMM_CONFIG:-$DIMM_ROOT/config.json}"
MNT_DEFAULT="$DIMM_ROOT/mnt"
SHM_BASE="/dev/shm/singular-dimm"
SOFT_LIMIT_FILE="$DIMM_ROOT/soft-limit.bytes"
# Hard cap = min(DIMM_HARD_CAP_GB or 4, real /dev/shm size in whole GiB). Inside the hub
# container /dev/shm is 64M unless compose sets shm_size, so the cap is honest (0 → create refuses).
SHM_TOTAL_KIB=$(df -kP /dev/shm 2>/dev/null | awk 'NR==2 {print $2}')
SHM_TOTAL_KIB=${SHM_TOTAL_KIB:-0}
SHM_GB=$(awk -v k="$SHM_TOTAL_KIB" 'BEGIN { printf "%d", int(k/1024/1024) }')
BOX_HARD_CAP_GB=${DIMM_HARD_CAP_GB:-4}
if (( SHM_GB < BOX_HARD_CAP_GB )); then BOX_HARD_CAP_GB=$SHM_GB; fi
MIN_AVAILABLE_GI=2.5
RESERVE_GI=2
SUBDIRS=(models kv symbols ollama sigil)

usage() {
  cat <<EOF
Usage: dimmctl.sh <status|create|destroy|path|hook-ollama> [options]
  status
  create --size-gb N
  destroy
  path
  hook-ollama   # symlink OLLAMA_MODELS into dimm/ollama if mounted
Env:
  DIMM_FORCE=1     bypass soft caps (still refuses available < 2.5Gi unless forced hard)
  DIMM_ROOT=path   default /workspace/dimm-drive
EOF
}

mem_available_kib() {
  awk '/^MemAvailable:/ {print $2}' /proc/meminfo
}

mem_total_kib() {
  awk '/^MemTotal:/ {print $2}' /proc/meminfo
}

kib_to_gi() {
  # print float Gi
  awk -v k="$1" 'BEGIN { printf "%.3f", k/1024/1024 }'
}

floor_half_available_gb() {
  local kib avail_gb
  kib=$(mem_available_kib)
  # floor(available_gi * 0.5)
  awk -v k="$kib" 'BEGIN { printf "%d", int((k/1024/1024)*0.5) }'
}

ensure_config_skeleton() {
  mkdir -p "$DIMM_ROOT"
  if [[ ! -f "$CONFIG_JSON" ]]; then
    cat > "$CONFIG_JSON" <<JSON
{
  "version": 1,
  "hold": "HOLD_VYRNA_UNSYNC",
  "lattice_sync": false,
  "local": {
    "enabled": false,
    "backend": "shm-quota",
    "sizeGb": 0,
    "mountPath": "$MNT_DEFAULT",
    "shmPath": "$SHM_BASE",
    "subdirs": ["models", "kv", "symbols", "ollama", "sigil"]
  },
  "external": {
    "enabled": false,
    "host": "",
    "sshUser": "",
    "tmpfsPath": "/dev/shm/singular-dimm",
    "note": "Remote SSH/RunPod pod with matching tmpfs mirror — fill host later; never store keys here"
  },
  "runpod": {
    "enabled": false,
    "endpointId": "",
    "podId": "",
    "tmpfsPath": "/dev/shm/singular-dimm",
    "note": "Uses RUNPOD_API_KEY from env if present — never print key"
  },
  "sigil2vec": {
    "cacheSubdir": "sigil",
    "badge": "STUB_HASH",
    "encoder": "STUB_HASH",
    "mode": "STUB_HASH",
    "opencvAvailable": false,
    "note": "Sigil2vec glyph/image→~128-D on DIMM; LIVE_OPENCV when cv2 importable else STUB_HASH"
  },
  "safety": {
    "boxHardCapGb": $BOX_HARD_CAP_GB,
    "minAvailableGi": $MIN_AVAILABLE_GI,
    "reserveGi": $RESERVE_GI
  }
}
JSON
  fi
}

read_json_field() {
  # tiny jq-free reader for simple "key": value
  local key="$1" file="$2"
  python3 - "$key" "$file" <<'PY'
import json,sys
key, path = sys.argv[1], sys.argv[2]
try:
    with open(path) as f:
        d = json.load(f)
except Exception:
    print("")
    sys.exit(0)
cur = d
for part in key.split("."):
    if isinstance(cur, dict) and part in cur:
        cur = cur[part]
    else:
        print("")
        sys.exit(0)
if isinstance(cur, bool):
    print("true" if cur else "false")
elif cur is None:
    print("")
else:
    print(cur)
PY
}

write_config_local() {
  local enabled="$1" backend="$2" size_gb="$3" mount_path="$4"
  python3 - "$CONFIG_JSON" "$enabled" "$backend" "$size_gb" "$mount_path" <<'PY'
import json,sys
path, enabled, backend, size_gb, mount_path = sys.argv[1:6]
with open(path) as f:
    d = json.load(f)
d.setdefault("local", {})
d["local"]["enabled"] = enabled.lower() in ("1","true","yes")
d["local"]["backend"] = backend
d["local"]["sizeGb"] = float(size_gb)
d["local"]["mountPath"] = mount_path
d["local"]["shmPath"] = "/dev/shm/singular-dimm"
d["updatedAt"] = __import__("datetime").datetime.now().astimezone().isoformat()
with open(path, "w") as f:
    json.dump(d, f, indent=2)
    f.write("\n")
PY
}

resolve_active_path() {
  if [[ -d "$MNT_DEFAULT" ]] && [[ -f "$MNT_DEFAULT/.dimm-drive" ]]; then
    echo "$MNT_DEFAULT"
    return 0
  fi
  if [[ -d "$SHM_BASE" ]] && [[ -f "$SHM_BASE/.dimm-drive" ]]; then
    echo "$SHM_BASE"
    return 0
  fi
  # config may point elsewhere
  local mp
  mp=$(read_json_field "local.mountPath" "$CONFIG_JSON" 2>/dev/null || true)
  if [[ -n "$mp" && -d "$mp" && -f "$mp/.dimm-drive" ]]; then
    echo "$mp"
    return 0
  fi
  return 1
}

make_subdirs() {
  local base="$1"
  local s
  for s in "${SUBDIRS[@]}"; do
    mkdir -p "$base/$s"
  done
  # soft-limit marker + identity
  cat > "$base/.dimm-drive" <<MARK
dimm-drive=1
backend=${2:-shm-quota}
created=$(date -Iseconds)
hold=HOLD_VYRNA_UNSYNC
MARK
  chmod 644 "$base/.dimm-drive" 2>/dev/null || true
}

compute_max_gb() {
  local requested="$1"
  local avail_kib half forced
  avail_kib=$(mem_available_kib)
  half=$(floor_half_available_gb)
  forced="${DIMM_FORCE:-0}"

  # refuse if available < 2.5Gi unless DIMM_FORCE=1
  python3 - "$requested" "$avail_kib" "$half" "$BOX_HARD_CAP_GB" "$MIN_AVAILABLE_GI" "$RESERVE_GI" "$forced" <<'PY'
import sys
req = float(sys.argv[1])
avail_kib = float(sys.argv[2])
half = int(sys.argv[3])
hard_cap = float(sys.argv[4])
min_avail = float(sys.argv[5])
reserve = float(sys.argv[6])
force = sys.argv[7] in ("1","true","yes")
avail_gi = avail_kib / 1024 / 1024
if avail_gi < min_avail and not force:
    print(f"REFUSE:available={avail_gi:.3f}Gi < {min_avail}Gi (set DIMM_FORCE=1 to override)")
    sys.exit(2)
# never take last 2Gi for OS
max_leave = max(0.0, avail_gi - reserve)
cap = min(req, float(half), hard_cap, max_leave)
if force:
    # still never exceed hard box cap unless explicitly absurd; keep hard_cap
    cap = min(req, hard_cap, max(0.1, avail_gi - 0.5))
if cap < 0.1:
    print(f"REFUSE:computed_cap={cap:.3f}Gb too small (avail={avail_gi:.3f}Gi half={half} leave={max_leave:.3f})")
    sys.exit(2)
# print allowed GB (1 decimal ok)
print(f"{cap:.3f}")
PY
}

cmd_status() {
  ensure_config_skeleton
  local avail_kib total_kib active backend size_gb used_bytes=""
  avail_kib=$(mem_available_kib)
  total_kib=$(mem_total_kib)
  backend=$(read_json_field "local.backend" "$CONFIG_JSON")
  size_gb=$(read_json_field "local.sizeGb" "$CONFIG_JSON")
  active=""
  if active=$(resolve_active_path); then
    used_bytes=$(du -sb "$active" 2>/dev/null | awk '{print $1}')
  else
    active="(unmounted)"
  fi
  local soft=""
  [[ -f "$SOFT_LIMIT_FILE" ]] && soft=$(cat "$SOFT_LIMIT_FILE")
  python3 - <<PY
import json, os
cfg_path = "$CONFIG_JSON"
with open(cfg_path) as f:
    cfg = json.load(f)
avail_gi = int("$avail_kib")/1024/1024
total_gi = int("$total_kib")/1024/1024
out = {
  "ok": True,
  "service": "dimm-drive",
  "hold": "HOLD_VYRNA_UNSYNC",
  "lattice_sync": False,
  "host": {
    "memTotalGi": round(total_gi, 3),
    "memAvailableGi": round(avail_gi, 3),
    "shmSizeGi": round(int("$SHM_TOTAL_KIB")/1024/1024, 3),
    "boxHardCapGb": $BOX_HARD_CAP_GB,
  },
  "local": {
    "enabled": cfg.get("local", {}).get("enabled", False),
    "backend": "$backend" or cfg.get("local", {}).get("backend"),
    "sizeGb": float("$size_gb" or 0) if "$size_gb" else cfg.get("local", {}).get("sizeGb", 0),
    "path": "$active",
    "usedBytes": int("$used_bytes") if "$used_bytes".isdigit() else None,
    "softLimitBytes": int("$soft") if "$soft".isdigit() else None,
    "subdirs": cfg.get("local", {}).get("subdirs", []),
  },
  "tiers": {
    "local": bool(cfg.get("local", {}).get("enabled")),
    "external": bool(cfg.get("external", {}).get("enabled")),
    "runpod": bool(cfg.get("runpod", {}).get("enabled")),
  },
  "external": {k: v for k, v in cfg.get("external", {}).items() if k != "sshKeyPath"},
  "runpod": {k: v for k, v in cfg.get("runpod", {}).items()},
  "sigil2vec": cfg.get("sigil2vec", {}),
  "runpodApiKeyPresent": bool(os.environ.get("RUNPOD_API_KEY")),
}
print(json.dumps(out, indent=2))
PY
}

cmd_create() {
  local size_gb=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --size-gb) size_gb="${2:-}"; shift 2 ;;
      *) echo "unknown arg: $1" >&2; usage; exit 1 ;;
    esac
  done
  if [[ -z "$size_gb" ]]; then
    echo "create requires --size-gb N" >&2
    exit 1
  fi
  ensure_config_skeleton

  local allowed
  if ! allowed=$(compute_max_gb "$size_gb"); then
    echo "$allowed" >&2
    exit 2
  fi
  # if compute printed REFUSE it already exited; allowed is numeric
  if [[ "$allowed" == REFUSE:* ]]; then
    echo "$allowed" >&2
    exit 2
  fi

  local bytes
  bytes=$(python3 -c "print(int(float('$allowed') * 1024**3))")
  echo "$bytes" > "$SOFT_LIMIT_FILE"

  local backend="shm-quota"
  local target="$SHM_BASE"
  mkdir -p "$SHM_BASE" "$MNT_DEFAULT"

  # Try real tmpfs mount (may fail without privileges) — non-fatal
  if command -v mount >/dev/null 2>&1; then
    if mountpoint -q "$MNT_DEFAULT" 2>/dev/null; then
      backend="tmpfs"
      target="$MNT_DEFAULT"
    else
      if mount -t tmpfs -o "size=${bytes},mode=0755,uid=$(id -u),gid=$(id -g)" dimm-drive "$MNT_DEFAULT" 2>/tmp/dimm-mount.err; then
        backend="tmpfs"
        target="$MNT_DEFAULT"
      elif sudo -n mount -t tmpfs -o "size=${bytes},mode=0755,uid=$(id -u),gid=$(id -g)" dimm-drive "$MNT_DEFAULT" 2>/tmp/dimm-mount.err; then
        backend="tmpfs"
        target="$MNT_DEFAULT"
      else
        # bind/symlink shm into mnt for stable path
        backend="shm-quota"
        target="$SHM_BASE"
        mkdir -p "$SHM_BASE"
        # expose via mnt as symlink for consumers expecting /workspace/dimm-drive/mnt
        rm -rf "$MNT_DEFAULT" 2>/dev/null || true
        ln -sfn "$SHM_BASE" "$MNT_DEFAULT"
      fi
    fi
  else
    mkdir -p "$SHM_BASE"
    ln -sfn "$SHM_BASE" "$MNT_DEFAULT"
  fi

  make_subdirs "$target" "$backend"
  # if mnt is symlink, marker already on shm; ensure mnt resolves
  write_config_local true "$backend" "$allowed" "$MNT_DEFAULT"

  # optional ollama hook hint file
  cat > "$target/ollama/README.txt" <<EOF
Point OLLAMA_MODELS here for RAM-backed model blobs when size allows.
  export OLLAMA_MODELS=$MNT_DEFAULT/ollama
Or: dimmctl.sh hook-ollama
EOF

  echo "OK created backend=$backend sizeGb=$allowed path=$MNT_DEFAULT (-> $target) softLimitBytes=$bytes"
  cmd_status
}

cmd_destroy() {
  ensure_config_skeleton
  local target=""
  target=$(resolve_active_path || true)
  if mountpoint -q "$MNT_DEFAULT" 2>/dev/null; then
    umount "$MNT_DEFAULT" 2>/dev/null || sudo -n umount "$MNT_DEFAULT" 2>/dev/null || true
  fi
  # remove symlink mnt
  if [[ -L "$MNT_DEFAULT" ]]; then
    rm -f "$MNT_DEFAULT"
  fi
  if [[ -d "$SHM_BASE" ]]; then
    # wipe contents but keep parent if busy
    find "$SHM_BASE" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
    rmdir "$SHM_BASE" 2>/dev/null || true
  fi
  # if mnt was a real dir leftover
  if [[ -d "$MNT_DEFAULT" ]] && [[ ! -L "$MNT_DEFAULT" ]]; then
    find "$MNT_DEFAULT" -mindepth 1 -maxdepth 1 -exec rm -rf {} + 2>/dev/null || true
  fi
  rm -f "$SOFT_LIMIT_FILE"
  write_config_local false "shm-quota" 0 "$MNT_DEFAULT"
  echo "OK destroyed"
  cmd_status
}

cmd_path() {
  if p=$(resolve_active_path); then
    echo "$p"
    exit 0
  fi
  echo "(unmounted)" >&2
  exit 1
}

cmd_hook_ollama() {
  local p
  if ! p=$(resolve_active_path); then
    echo "DIMM not mounted — create first" >&2
    exit 1
  fi
  mkdir -p "$p/ollama"
  local hook="$DIMM_ROOT/ollama-hook.env"
  cat > "$hook" <<EOF
# Generated by dimmctl.sh hook-ollama — source this; never commit secrets
export OLLAMA_MODELS="$p/ollama"
# optional: export OLLAMA_KEEP_ALIVE=5m
EOF
  echo "Wrote $hook"
  echo "source $hook"
  # soft link from common local-ai paths if present
  for cand in \
    /workspace/singular-ty-engines/local-ai-build/ollama-models \
    /workspace/ollama-models; do
    parent=$(dirname "$cand")
    if [[ -d "$parent" ]]; then
      ln -sfn "$p/ollama" "$cand"
      echo "linked $cand -> $p/ollama"
    fi
  done
}

ensure_config_skeleton

case "${1:-}" in
  status) shift; cmd_status "$@" ;;
  create) shift; cmd_create "$@" ;;
  destroy) shift; cmd_destroy "$@" ;;
  path) shift; cmd_path "$@" ;;
  hook-ollama) shift; cmd_hook_ollama "$@" ;;
  -h|--help|help|"") usage; exit 0 ;;
  *) echo "unknown command: $1" >&2; usage; exit 1 ;;
esac
