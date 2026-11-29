#!/usr/bin/env python3
"""
Path-filtering gate between the public tunnel and the hub (phone line add-in).
Listens on 127.0.0.1:${PHONE_GATE_PORT:-9311}. Forwards ONLY:
  POST /api/phone-suite/twilio/(voice|turn|status|sms)
  GET  /api/phone-suite/audio/<32 hex>?exp=…&sig=… (signed, expiring)
to the hub at ${HUB_URL:-http://127.0.0.1:3100}; everything else gets 404 and never reaches the hub.
Point cloudflared (or any tunnel) at this gate, never at :3100. The routes themselves still verify
X-Twilio-Signature. Bodies capped at 64 KiB. No request logging.
Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import json, os, re, urllib.parse, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HUB = os.environ.get("HUB_URL", "http://127.0.0.1:3100").rstrip("/")
PORT = int(os.environ.get("PHONE_GATE_PORT", "9311"))
POST_OK = re.compile(r"^/api/phone-suite/twilio/(voice|turn|status|sms)(\?[A-Za-z0-9=&_.-]*)?$")
GET_OK = re.compile(r"^/api/phone-suite/audio/[a-f0-9]{32}\?exp=[0-9]{10,16}&sig=[a-f0-9]{64}$")
PASS_HEADERS = ("content-type", "x-twilio-signature", "user-agent", "i-twilio-idempotency-token")


class Gate(BaseHTTPRequestHandler):
    server_version = "hub-gate/1"

    def log_message(self, *a):
        pass

    def _deny(self):
        self.send_response(404)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _forward(self, method, body=None, content_type=None):
        headers = {k: v for k, v in self.headers.items() if k.lower() in PASS_HEADERS}
        if content_type:
            headers = {k: v for k, v in headers.items() if k.lower() != "content-type"}
            headers["Content-Type"] = content_type
        req = urllib.request.Request(HUB + self.path, data=body, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                data, code, ctype = r.read(), r.status, r.headers.get("Content-Type", "")
        except urllib.error.HTTPError as e:
            data, code, ctype = e.read(), e.code, e.headers.get("Content-Type", "")
        except Exception:
            data, code, ctype = b"", 502, "text/plain"
        self.send_response(code)
        if ctype:
            self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        return self._forward("GET") if GET_OK.match(self.path) else self._deny()

    def do_POST(self):
        if not POST_OK.match(self.path):
            return self._deny()
        n = int(self.headers.get("Content-Length") or 0)
        if n > 65536:
            return self._deny()
        raw = self.rfile.read(n) if n else b""
        # Twilio posts application/x-www-form-urlencoded; the hub's pinned CSRF gate only accepts JSON
        # on these routes, so re-encode losslessly as {"params": {...}} (signature is over the params).
        pairs = urllib.parse.parse_qsl(raw.decode("utf-8", "replace"), keep_blank_values=True)
        body = json.dumps({"params": dict(pairs)}).encode()
        self._forward("POST", body, content_type="application/json")

    def do_PUT(self):
        self._deny()

    do_DELETE = do_PATCH = do_OPTIONS = do_HEAD = do_PUT


if __name__ == "__main__":
    print("hub webhook gate on 127.0.0.1:%d -> %s (phone-suite paths only)" % (PORT, HUB), flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Gate).serve_forever()
