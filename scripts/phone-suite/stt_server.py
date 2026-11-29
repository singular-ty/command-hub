#!/usr/bin/env python3
"""
Local faster-whisper STT sidecar for the Command Hub phone suite.
POST /transcribe (body = WAV bytes, Authorization: Bearer $PHONE_STT_TOKEN) -> {"text","language","ms"}
GET  /health -> {"ok","model","device"}
Binds only to the addresses in PHONE_STT_BIND (default 127.0.0.1,172.18.0.1 — loopback + the hub's
docker bridge gateway). Audio is held in memory only; nothing is written to disk.
Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import glob, hmac, io, json, os, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

venv = sys.prefix
libs = []
for pkg in ("cublas", "cudnn"):
    libs += glob.glob(os.path.join(venv, "lib", "python*", "site-packages", "nvidia", pkg, "lib"))
if libs and "STT_LD_SET" not in os.environ:
    os.environ["LD_LIBRARY_PATH"] = ":".join(libs + [os.environ.get("LD_LIBRARY_PATH", "")])
    os.environ["STT_LD_SET"] = "1"
    os.execv(sys.executable, [sys.executable] + sys.argv)

from faster_whisper import WhisperModel  # noqa: E402

MODEL = os.environ.get("PHONE_STT_MODEL", "large-v3-turbo")
TOKEN = os.environ.get("PHONE_STT_TOKEN", "")
PORT = int(os.environ.get("PHONE_STT_PORT", "9310"))
BIND = [b.strip() for b in os.environ.get("PHONE_STT_BIND", "127.0.0.1,172.18.0.1").split(",") if b.strip()]
MAX_BYTES = 8 * 1024 * 1024
if not TOKEN or len(TOKEN) < 24:
    sys.exit("PHONE_STT_TOKEN (>= 24 chars) is required")

try:
    model, device = WhisperModel(MODEL, device="cuda", compute_type="float16"), "cuda"
except Exception as e:  # noqa: BLE001
    print("cuda unavailable (%s); using cpu int8" % e, file=sys.stderr)
    model, device = WhisperModel(MODEL, device="cpu", compute_type="int8"), "cpu"
lock = threading.Lock()


class H(BaseHTTPRequestHandler):
    server_version = "hub-stt/1"

    def log_message(self, *a):  # no request logging (privacy)
        pass

    def _json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def _authed(self):
        got = self.headers.get("Authorization", "")
        return hmac.compare_digest(got.encode(), ("Bearer " + TOKEN).encode())

    def do_GET(self):
        if self.path != "/health":
            return self._json(404, {"error": "not found"})
        if not self._authed():
            return self._json(401, {"error": "unauthorized"})
        self._json(200, {"ok": True, "model": MODEL, "device": device})

    def do_POST(self):
        if self.path != "/transcribe":
            return self._json(404, {"error": "not found"})
        if not self._authed():
            return self._json(401, {"error": "unauthorized"})
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 44 or n > MAX_BYTES:
            return self._json(400, {"error": "wav body 44 B..8 MiB required"})
        data = self.rfile.read(n)
        t0 = time.time()
        with lock:
            segs, info = model.transcribe(io.BytesIO(data), beam_size=1, vad_filter=True, language=os.environ.get("PHONE_STT_LANG") or None)
            text = " ".join(s.text.strip() for s in segs).strip()
        self._json(200, {"text": text, "language": info.language, "ms": int((time.time() - t0) * 1000)})


servers = []
for addr in BIND:
    try:
        s = ThreadingHTTPServer((addr, PORT), H)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        servers.append(addr)
    except OSError as e:
        print("skip bind %s:%d (%s)" % (addr, PORT, e), file=sys.stderr)
if not servers:
    sys.exit("no bind address available")
print("hub-stt ready on %s port %d (%s, %s)" % (",".join(servers), PORT, MODEL, device), flush=True)
threading.Event().wait()
