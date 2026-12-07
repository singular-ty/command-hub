#!/usr/bin/env bash
# AURORA PORTABLE builder (docs/AURORA_PORTABLE.md). Produces a self-contained USB folder:
#
#   <out>/AURORA/
#     AURORA.cmd  AURORA.ps1  aurora.sh  make-env.sh  make-env.ps1  README-FIRST.txt  manifest.json  SHA256SUMS
#     launcher/   aurora-boot.mjs, aurora-envcrypt.mjs, models.json
#     app/        Next.js standalone server + .next/static + public + runtime-read repo dirs (git-tracked files only)
#     runtime/    node-win-x64/ node-linux-x64/      (official nodejs.org builds, SHA256 checked vs SHASUMS256.txt)
#     ai/         ollama-win/ ollama-linux/ models/  (official GitHub release builds, SHA256 checked vs sha256sum.txt)
#     config/     aurora.json (+ env.enc once you run make-env / init; never plaintext)
#     data/ logs/ (empty; everything the hub writes stays on the stick)
#   <out>/AURORA-portable-<commit>.zip   (same tree without models)
#
#   scripts/portable/build-portable.sh --out DIR [--dl DIR] [--skip-build] [--no-zip] [--no-linux] [--no-windows]
#        [--default-model TAG] [--models TAG,TAG]   (--models pulls through the stick's Linux Ollama; Windows: AURORA.cmd pull)
#
# Never copies .env*, data/, local-data/, hub.key or models from the build machine. Run from WSL/Linux.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
NODE_VERSION="${NODE_VERSION:-22.23.5}"
OLLAMA_VERSION="${OLLAMA_VERSION:-0.40.21}"
OUT=""; DL="${AURORA_PORTABLE_DL:-$HOME/.aurora-portable-dl}"; SKIP_BUILD=0; ZIP=1; LINUX=1; WIN=1; MODELS=""; DEFAULT_MODEL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift ;;
    --dl) DL="$2"; shift ;;
    --skip-build) SKIP_BUILD=1 ;;
    --no-zip) ZIP=0 ;;
    --no-linux) LINUX=0 ;;
    --no-windows) WIN=0 ;;
    --models) MODELS="$2"; shift ;;
    --default-model) DEFAULT_MODEL="$2"; shift ;;
    -h|--help) sed -n '2,20p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
[ -n "$OUT" ] || { echo "--out DIR is required" >&2; exit 2; }
command -v python3 >/dev/null || { echo "python3 required" >&2; exit 2; }
T0=$(date +%s)
log() { echo "[build-portable +$(( $(date +%s) - T0 ))s] $*"; }

mkdir -p "$OUT" "$DL"
OUT="$(cd "$OUT" && pwd)"
DST="$OUT/AURORA"
COMMIT="$(git -C "$REPO" rev-parse --short HEAD)"
DIRTY="$(git -C "$REPO" status --porcelain --untracked-files=no | wc -l | tr -d ' ')"

# ---------------------------------------------------------------- 1. hub build (standalone)
cd "$REPO"
if [ "$SKIP_BUILD" = 0 ]; then
  log "next build (AURORA_PORTABLE=1 -> output: standalone)"
  [ -d node_modules ] || npm ci --no-audit --no-fund
  AURORA_PORTABLE=1 NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=8192}" npx next build
fi
[ -f .next/standalone/server.js ] || { echo "no .next/standalone/server.js (build with AURORA_PORTABLE=1)" >&2; exit 5; }

# ---------------------------------------------------------------- 2. downloads + checksum verification
fetch() { # url file
  if [ ! -s "$DL/$2" ]; then log "download $1"; curl -fSL --retry 3 -o "$DL/$2.part" "$1" && mv "$DL/$2.part" "$DL/$2"; fi
}
verify() { # sumsfile file
  local want got
  want="$(awk -v f="$2" '{n=$2; sub(/^\*/,"",n); sub(/^\.\//,"",n); if (n==f) print $1}' "$DL/$1")"
  [ -n "$want" ] || { echo "no checksum for $2 in $1" >&2; exit 6; }
  got="$(sha256sum "$DL/$2" | cut -d' ' -f1)"
  [ "$want" = "$got" ] || { echo "CHECKSUM MISMATCH $2 (want $want got $got)" >&2; rm -f "$DL/$2"; exit 6; }
  log "sha256 ok $2"
  echo "$2 $got" >> "$DL/.verified-$COMMIT"
}
: > "$DL/.verified-$COMMIT"
NODE_SUMS="node-v$NODE_VERSION-SHASUMS256.txt"; OLLAMA_SUMS="ollama-v$OLLAMA_VERSION-sha256sum.txt"
fetch "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" "$NODE_SUMS"
fetch "https://github.com/ollama/ollama/releases/download/v$OLLAMA_VERSION/sha256sum.txt" "$OLLAMA_SUMS"
NODE_WIN="node-v$NODE_VERSION-win-x64.zip"; NODE_LNX="node-v$NODE_VERSION-linux-x64.tar.xz"
OLL_WIN="ollama-windows-amd64.zip"; OLL_LNX="ollama-linux-amd64.tar.zst"
if [ "$WIN" = 1 ]; then
  fetch "https://nodejs.org/dist/v$NODE_VERSION/$NODE_WIN" "$NODE_WIN"; verify "$NODE_SUMS" "$NODE_WIN"
  fetch "https://github.com/ollama/ollama/releases/download/v$OLLAMA_VERSION/$OLL_WIN" "$OLL_WIN"; verify "$OLLAMA_SUMS" "$OLL_WIN"
fi
if [ "$LINUX" = 1 ]; then
  fetch "https://nodejs.org/dist/v$NODE_VERSION/$NODE_LNX" "$NODE_LNX"; verify "$NODE_SUMS" "$NODE_LNX"
  fetch "https://github.com/ollama/ollama/releases/download/v$OLLAMA_VERSION/$OLL_LNX" "$OLL_LNX"; verify "$OLLAMA_SUMS" "$OLL_LNX"
fi

# ---------------------------------------------------------------- 3. assemble (keeps an existing stick's data/, config/, logs/, ai/models/)
log "assemble $DST"
mkdir -p "$DST"
KEEP_APP_DATA=""
if [ -d "$DST/app/data" ] || [ -d "$DST/app/local-data" ]; then
  KEEP_APP_DATA="$DST/.app-data-keep-$$"; mkdir -p "$KEEP_APP_DATA"
  for d in data local-data; do [ -d "$DST/app/$d" ] && mv "$DST/app/$d" "$KEEP_APP_DATA/$d"; done
fi
rm -rf "$DST/app" "$DST/launcher" "$DST/runtime" "$DST/ai/ollama-win" "$DST/ai/ollama-linux"
mkdir -p "$DST"/{app,launcher,runtime,ai/models,config,data,logs}
# standalone server (traced node_modules + compiled routes)
tar -C .next/standalone -cf - . | tar -C "$DST/app" -xf -
mkdir -p "$DST/app/.next"
rm -rf "$DST/app/.next/static"; cp -r .next/static "$DST/app/.next/static"
# API routes read these from process.cwd() at request time (see Dockerfile): ship git-tracked files only
git ls-files -z -- public modules scripts lib docs config hub-skills knowledge companions agents systems data vault heimdal boot frames \
  package.json next.config.mjs middleware.ts .env.example ghostnode_config.json | tar --null -T - -cf - | tar -C "$DST/app" -xf -
rm -rf "$DST/app/data" "$DST/app/local-data"
if [ -n "$KEEP_APP_DATA" ]; then
  for d in data local-data; do [ -d "$KEEP_APP_DATA/$d" ] && mv "$KEEP_APP_DATA/$d" "$DST/app/$d"; done
  rmdir "$KEEP_APP_DATA" 2>/dev/null || true
  log "kept the stick's existing app/data + app/local-data"
fi
# seed tracked data files (personas, tumbleweed packs) without touching existing ones
git ls-files -z -- data | tar --null -T - -cf - | tar -C "$DST/app" --skip-old-files -xf -
mkdir -p "$DST/app/local-data"
# refuse to ship secrets
LEAK="$(cd "$DST/app" && find . \( -name '.env*' ! -name '.env.example' \) -o -name 'hub.key' -o -name '*.pem' -o -name '*.p12' -o -name 'id_rsa*' -o -name 'id_ed25519*' -o -path './local-data/secrets*' | grep -v '^\./local-data$' || true)"
if [ -n "$LEAK" ]; then echo "REFUSING: secret-looking files in app/:" >&2; echo "$LEAK" >&2; exit 7; fi

# launcher + entry points
cp scripts/portable/aurora-boot.mjs scripts/portable/aurora-envcrypt.mjs scripts/portable/models.json "$DST/launcher/"
cp scripts/portable/AURORA.cmd scripts/portable/AURORA.ps1 scripts/portable/aurora.sh scripts/portable/make-env.sh scripts/portable/make-env.ps1 scripts/portable/README-FIRST.txt "$DST/"
cp docs/AURORA_PORTABLE.md "$DST/AURORA_PORTABLE.md"
chmod +x "$DST/aurora.sh" "$DST/make-env.sh" 2>/dev/null || true
CONF_MODEL="${DEFAULT_MODEL:-$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["default"])' scripts/portable/models.json)}"
if [ ! -f "$DST/config/aurora.json" ] || [ -n "$DEFAULT_MODEL" ]; then
  printf '{\n "port": 3300,\n "ollamaPort": 11500,\n "model": "%s"\n}\n' "$CONF_MODEL" > "$DST/config/aurora.json"
fi

# ---------------------------------------------------------------- 4. runtimes
if [ "$WIN" = 1 ]; then
  log "extract Node (win-x64) + Ollama (windows-amd64)"
  python3 - "$DL/$NODE_WIN" "$DST/runtime/node-win-x64" <<'PY'
import sys, zipfile, os, shutil
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src) as z:
    for i in z.infolist():
        parts = i.filename.split("/", 1)
        if len(parts) < 2 or not parts[1]: continue
        out = os.path.join(dst, parts[1])
        if i.is_dir(): os.makedirs(out, exist_ok=True); continue
        os.makedirs(os.path.dirname(out), exist_ok=True)
        with z.open(i) as r, open(out, "wb") as w: shutil.copyfileobj(r, w, 1 << 20)
PY
  mkdir -p "$DST/ai/ollama-win"
  python3 -c 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$DL/$OLL_WIN" "$DST/ai/ollama-win"
fi
if [ "$LINUX" = 1 ]; then
  log "extract Node (linux-x64) + Ollama (linux-amd64, symlinks flattened for exFAT/FAT sticks)"
  mkdir -p "$DST/runtime/node-linux-x64"
  tar -xJf "$DL/$NODE_LNX" -C "$DST/runtime/node-linux-x64" --strip-components=1 --wildcards '*/bin/node' '*/LICENSE' '*/README.md'
  STAGE="$(mktemp -d)"
  node -e 'const z=require("zlib");if(!z.createZstdDecompress){console.error("node >=22.15 needed for zstd");process.exit(1)}process.stdin.pipe(z.createZstdDecompress()).pipe(process.stdout)' < "$DL/$OLL_LNX" | tar -xf - -C "$STAGE"
  python3 - "$STAGE" <<'PY'
# exFAT/FAT32 sticks cannot hold symlinks. For each symlink group keep ONE real file under the name the loader
# needs (a DT_NEEDED entry somewhere in the tree, else the SONAME-style name). Libraries under 64 MB keep every
# name as a copy; big ones (cuBLAS) keep only the names something links against.
import os, sys, subprocess, re, shutil
root = sys.argv[1]
needed = set()
for d, _, fs in os.walk(root):
    for f in fs:
        p = os.path.join(d, f)
        if os.path.islink(p) or not os.path.isfile(p): continue
        with open(p, "rb") as h:
            if h.read(4) != b"\x7fELF": continue
        out = subprocess.run(["readelf", "-d", p], capture_output=True, text=True).stdout
        needed.update(re.findall(r"\(NEEDED\)\s+Shared library: \[([^\]]+)\]", out))
groups = {}
for d, _, fs in os.walk(root):
    for f in fs:
        p = os.path.join(d, f)
        if os.path.islink(p):
            groups.setdefault(os.path.realpath(p), []).append(p)
for real, links in groups.items():
    names = [os.path.basename(l) for l in links]
    want = [l for l in links if os.path.basename(l) in needed]
    if not want:
        sonames = [l for l in links if re.search(r"\.so\.\d+$", os.path.basename(l))]
        want = sonames[:1] or links[:1]
    small = os.path.getsize(real) < 64 * 1024 * 1024
    if small:  # cheap: keep every name (covers dlopen() by versioned name, e.g. libnvrtc-builtins.so.13.0)
        want = want + [l for l in links if l not in want]
    for l in links: os.unlink(l)
    first, rest = want[0], want[1:]
    os.rename(real, first)
    for extra in rest: shutil.copy2(first, extra)
    if small or os.path.basename(real) in needed: shutil.copy2(first, real)
    print(f"  {os.path.relpath(first, root)} <- {', '.join(n for n in names if n != os.path.basename(first)) or '-'} (was {os.path.basename(real)})")
PY
  rm -rf "$DST/ai/ollama-linux"; mkdir -p "$DST/ai/ollama-linux"
  cp -r "$STAGE"/. "$DST/ai/ollama-linux/"
  rm -rf "$STAGE"
  chmod +x "$DST/runtime/node-linux-x64/bin/node" "$DST/ai/ollama-linux/bin/ollama" 2>/dev/null || true
fi

# ---------------------------------------------------------------- 5. optional model pull (Linux side)
if [ -n "$MODELS" ]; then
  [ "$LINUX" = 1 ] || { echo "--models needs the Linux runtime (or use AURORA.cmd pull on Windows)" >&2; exit 2; }
  log "pull models: $MODELS"
  "$DST/runtime/node-linux-x64/bin/node" "$DST/launcher/aurora-boot.mjs" pull ${MODELS//,/ }
fi

# ---------------------------------------------------------------- 6. manifest + SHA256SUMS
log "manifest + SHA256SUMS"
python3 - "$DST" "$COMMIT" "$DIRTY" "$NODE_VERSION" "$OLLAMA_VERSION" "$DL/.verified-$COMMIT" "$CONF_MODEL" <<'PY'
import os, sys, json, hashlib, datetime
dst, commit, dirty, nodev, ollv, verified, model = sys.argv[1:8]
skip_top = {"data", "logs"}
def skipped(rel):
    top = rel.split("/", 1)[0]
    return top in skip_top or rel.startswith("ai/models/") or rel.startswith("config/env.enc") or rel in ("SHA256SUMS", "manifest.json")
files, sizes = [], {}
for d, dirs, fs in os.walk(dst):
    dirs[:] = [x for x in dirs if not x.startswith(".app-data-keep")]
    for f in fs:
        p = os.path.join(d, f); rel = os.path.relpath(p, dst).replace(os.sep, "/")
        top = rel.split("/", 1)[0]
        sz = os.path.getsize(p)
        key = "ai/models" if rel.startswith("ai/models/") else ("/".join(rel.split("/")[:2]) if top in ("runtime", "ai") else top)
        sizes[key] = sizes.get(key, 0) + sz
        if not skipped(rel): files.append(rel)
files.sort()
with open(os.path.join(dst, "SHA256SUMS"), "w", newline="\n") as out:
    for rel in files:
        h = hashlib.sha256()
        with open(os.path.join(dst, rel), "rb") as r:
            for b in iter(lambda: r.read(1 << 20), b""): h.update(b)
        out.write(f"{h.hexdigest()}  {rel}\n")
src = [dict(zip(("file", "sha256"), l.split())) for l in open(verified) if l.strip()]
manifest = {
    "name": "AURORA BLACK portable command hub",
    "builtAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "gitCommit": commit, "uncommittedTrackedChanges": int(dirty),
    "node": nodev, "ollama": ollv, "defaultModel": model,
    "upstreamDownloadsVerified": src,
    "filesHashed": len(files),
    "sizesBytes": dict(sorted(sizes.items())),
    "totalBytes": sum(sizes.values()),
    "totalBytesWithoutModels": sum(v for k, v in sizes.items() if k != "ai/models"),
}
json.dump(manifest, open(os.path.join(dst, "manifest.json"), "w"), indent=1)
print(json.dumps({k: manifest[k] for k in ("gitCommit", "filesHashed", "totalBytes", "totalBytesWithoutModels")}))
PY

# ---------------------------------------------------------------- 7. zip (no models, no data, no env.enc)
if [ "$ZIP" = 1 ]; then
  Z="$OUT/AURORA-portable-$COMMIT.zip"
  log "zip -> $Z"
  python3 - "$DST" "$Z" <<'PY'
import os, sys, zipfile
dst, z = sys.argv[1:3]
base = os.path.dirname(dst)
with zipfile.ZipFile(z + ".part", "w", zipfile.ZIP_DEFLATED, compresslevel=1, allowZip64=True) as zf:
    for d, dirs, fs in os.walk(dst):
        dirs[:] = [x for x in dirs if not x.startswith(".app-data-keep")]
        rel_d = os.path.relpath(d, dst).replace(os.sep, "/")
        if rel_d.startswith(("ai/models", "data", "logs")) and rel_d not in ("data", "logs", "ai/models"): continue
        if rel_d in ("data", "logs", "ai/models"):
            zf.writestr(os.path.relpath(d, base).replace(os.sep, "/") + "/", ""); continue
        for f in fs:
            if rel_d == "config" and f.startswith("env.enc"): continue
            p = os.path.join(d, f)
            zf.write(p, os.path.relpath(p, base).replace(os.sep, "/"))
os.replace(z + ".part", z)
PY
  ( cd "$OUT" && sha256sum "$(basename "$Z")" > "$(basename "$Z").sha256" )
fi
log "done: $DST ($(du -sh "$DST" | cut -f1))"
