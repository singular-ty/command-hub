#!/usr/bin/env bash
# One-click installer: Voice Pipeline add-in (local faster-whisper STT sidecar on the host GPU).
# Idempotent. Creates a venv under ~/.local/share/command-hub/whisper-venv, installs faster-whisper
# + CUDA 12 runtime wheels, and pre-downloads the model. Never touches system Python or user files.
# Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
set -euo pipefail
VENV="${PHONE_STT_VENV:-$HOME/.local/share/command-hub/whisper-venv}"
MODEL="${PHONE_STT_MODEL:-large-v3-turbo}"
say() { printf '[voice-pipeline] %s\n' "$*"; }
if ! python3 -c 'import venv, ensurepip' 2>/dev/null; then
  say "python3-venv missing. Run: sudo apt-get install -y python3-venv   (then re-run this installer)"
  exit 2
fi
if [ ! -x "$VENV/bin/python" ]; then
  say "creating venv $VENV"
  mkdir -p "$(dirname "$VENV")"
  python3 -m venv "$VENV"
fi
"$VENV/bin/python" -m pip install --upgrade --quiet pip
say "installing faster-whisper + CUDA 12 runtime wheels (cuBLAS, cuDNN 9)"
"$VENV/bin/python" -m pip install --quiet "faster-whisper>=1.1" "nvidia-cublas-cu12" "nvidia-cudnn-cu12>=9,<10"
say "pre-downloading model $MODEL"
"$VENV/bin/python" - "$MODEL" <<'PY'
import sys, os, glob
venv = sys.prefix
libs = []
for pkg in ("cublas", "cudnn"):
    libs += glob.glob(os.path.join(venv, "lib", "python*", "site-packages", "nvidia", pkg, "lib"))
os.environ["LD_LIBRARY_PATH"] = ":".join(libs + [os.environ.get("LD_LIBRARY_PATH", "")])
from faster_whisper import WhisperModel
m = sys.argv[1]
try:
    WhisperModel(m, device="cuda", compute_type="float16")
    print("[voice-pipeline] model ready on cuda:", m)
except Exception as e:
    print("[voice-pipeline] cuda load failed (%s); falling back to cpu int8" % e)
    WhisperModel(m, device="cpu", compute_type="int8")
    print("[voice-pipeline] model ready on cpu:", m)
PY
say "done. Start the sidecar: bash scripts/addins/stt-sidecar.sh   (binds 127.0.0.1 + docker bridge only)"
