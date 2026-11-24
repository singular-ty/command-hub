"""Low/medium-interaction bait listener (asyncio, stdlib only). DEFENSIVE ONLY.

What it does: accepts inbound connections on bait ports, presents a believable banner /
canned protocol reply, records everything the visitor sends, optionally tarpits, and
writes a JSONL session log (one event per line, payloads base64 + sha256).

What it never does (enforced by test_no_outbound_invariant): it never opens an outbound
connection, never resolves or contacts the visitor, never executes anything it receives.
No hack-back. Received bytes are evidence, not instructions.

Bind guard:
  * host network stack  -> loopback only (127.0.0.0/8, ::1)
  * isolated lab netns  -> any address (the namespace itself has no route out)
  * ports 3140/8790/8791 are refused everywhere (live hub services);
    2375/2376/11434 refused on the host stack (real Docker daemon / Ollama live there).

Maturity: BUILT + TESTED. Provenance: CO-DESIGNED (S3v3n spec, assistant build).
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import ipaddress
import json
import os
import socket
import struct
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Optional

FORBIDDEN_PORTS_ALWAYS = {3140, 8790, 8791}
FORBIDDEN_PORTS_HOST = {2375, 2376, 11434}
MAX_SESSION_BYTES = 64 * 1024
IDLE_TIMEOUT_S = 8.0

# Banners are deliberately ordinary. The docker lure answers /version so automated
# 2375 hunters reveal their next request (container create/exec) -- nothing ever runs.
SSH_BANNER = b"SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5\r\n"
HTTP_BODY = b"<html><head><title>Welcome to nginx!</title></head><body><h1>Welcome to nginx!</h1></body></html>\n"
DOCKER_VERSION = json.dumps({
    "Platform": {"Name": "Docker Engine - Community"}, "Version": "24.0.7",
    "ApiVersion": "1.43", "Os": "linux", "Arch": "amd64", "KernelVersion": "5.15.0-91-generic",
}).encode()


def in_isolated_netns() -> bool:
    """True when the only interface in THIS network namespace is loopback (what unshare -rn
    gives us). Uses netlink via if_nameindex(), which is netns-aware; /sys/class/net is not
    (sysfs stays the host's mount inside an unprivileged netns)."""
    import socket
    try:
        names = {n for _, n in socket.if_nameindex()}
    except OSError:
        return False
    return names == {"lo"}


def bind_allowed(host: str, port: int, isolated: bool | None = None) -> tuple[bool, str]:
    if isolated is None:
        isolated = in_isolated_netns()
    if port in FORBIDDEN_PORTS_ALWAYS:
        return False, f"port {port} is reserved for live hub services"
    if not isolated and port in FORBIDDEN_PORTS_HOST:
        return False, f"port {port} belongs to a real host service; use it only inside the lab netns"
    if isolated:
        return True, "isolated lab netns"
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return False, f"bind host must be a literal IP, got {host!r}"
    if not ip.is_loopback:
        return False, "on the host stack the honeypot binds loopback only; run inside the lab netns for anything else"
    return True, "loopback"


@dataclass
class ServiceSpec:
    name: str            # ssh | http | redis | docker | telnet | raw
    port: int
    host: str = "127.0.0.1"
    tarpit_ms: int = 0   # >0: drip the banner one byte per tarpit_ms (endlessh-style)
    role: str = "bait"   # bait | mirror (Cerberus quarantine pen: same personality, every send tarpitted)


class SessionLog:
    def __init__(self, path: str | Path, listener: Optional[Callable[[dict], None]] = None):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._fh = open(self.path, "a", encoding="utf8")
        self.listener = listener

    def emit(self, **ev):
        ev.setdefault("ts", time.time())
        self._fh.write(json.dumps(ev, separators=(",", ":")) + "\n")
        self._fh.flush()
        if self.listener is not None:
            # Real-time tap (Cerberus Sentinel). A listener failure must never take the bait down.
            try:
                self.listener(dict(ev))
            except Exception as e:  # noqa: BLE001
                self._fh.write(json.dumps({"ts": time.time(), "event": "listener_error", "error": repr(e)[:300]}) + "\n")
                self._fh.flush()

    def close(self):
        self._fh.close()


def _rst_abort(w: asyncio.StreamWriter) -> None:
    """Tear a TCP session down with a real RST (SO_LINGER on, timeout 0, then abort)."""
    sock = w.get_extra_info("socket")
    if sock is not None:
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
        except OSError:
            pass
    w.transport.abort()


@dataclass
class Honeypot:
    services: list[ServiceSpec]
    log_path: str | Path
    isolated: bool | None = None
    on_event: Optional[Callable[[dict], None]] = None   # real-time event tap (Cerberus Sentinel)
    _servers: list = field(default_factory=list)
    stats: dict = field(default_factory=lambda: {"sessions": 0, "bytes_in": 0})
    # Userspace enforcement (used when kernel netfilter is unavailable): sources in `blocklist` get an
    # immediate RST on accept; sources in `steer` are served by the mirror personality on the bait port.
    blocklist: set = field(default_factory=set)
    steer: set = field(default_factory=set)
    _live: dict = field(default_factory=dict)

    async def start(self):
        self.log = SessionLog(self.log_path, self.on_event)
        for spec in self.services:
            ok, why = bind_allowed(spec.host, spec.port, self.isolated)
            if not ok:
                self.log.emit(event="bind_refused", service=spec.name, port=spec.port, reason=why)
                for srv in self._servers:
                    srv.close()
                self.log.close()
                raise PermissionError(why)
            srv = await asyncio.start_server(
                lambda r, w, s=spec: self._handle(r, w, s), spec.host, spec.port)
            self._servers.append(srv)
            self.log.emit(event="listen", service=spec.name, host=spec.host, port=spec.port, guard=why, role=spec.role)
        return self

    def live_sessions(self) -> dict:
        return {sid: {k: v for k, v in s.items() if k != "w"} for sid, s in self._live.items()}

    def kill_session(self, sid: str, reason: str = "") -> dict:
        """Containment: terminate an open session with a TCP RST. Must run on the honeypot's event loop
        thread. Returns what was captured before the kill (bytes in) and the teardown timestamp."""
        s = self._live.get(sid)
        if not s:
            return {"sid": sid, "killed": False, "reason": "session not open (already closed)"}
        s["killed"] = True
        _rst_abort(s["w"])
        ts = time.time()
        res = {"sid": sid, "killed": True, "teardown_ts": ts, "bytes_in_before_kill": s["bytes_in"],
               "src_ip": s["src_ip"], "dst_port": s["dst_port"], "age_s": round(ts - s["t0"], 3), "mechanism": "SO_LINGER=0+abort (TCP RST)"}
        self.log.emit(event="killed", ts=ts, **{k: v for k, v in res.items() if k not in ("teardown_ts",)}, reason=reason[:200])
        return res

    async def stop(self):
        for s in self._servers:
            s.close()
            await s.wait_closed()
        self.log.emit(event="stopped", **self.stats)
        self.log.close()

    async def _read(self, r: asyncio.StreamReader, sid: str, budget: list[int]) -> bytes:
        try:
            data = await asyncio.wait_for(r.read(4096), IDLE_TIMEOUT_S)
        except (asyncio.TimeoutError, ConnectionError):
            return b""
        if data:
            data = data[: max(0, budget[0])]
            budget[0] -= len(data)
            self.stats["bytes_in"] += len(data)
            if sid in self._live:
                self._live[sid]["bytes_in"] += len(data)
            self.log.emit(event="recv", sid=sid, len=len(data),
                          sha256=hashlib.sha256(data).hexdigest(),
                          b64=base64.b64encode(data).decode())
        return data

    async def _send(self, w: asyncio.StreamWriter, sid: str, data: bytes, tarpit_ms: int = 0):
        live = self._live.get(sid)
        if live and live.get("killed"):
            raise ConnectionResetError("session killed by containment")
        if live and live["role"] != "bait":
            tarpit_ms = max(tarpit_ms, live.get("mirror_tarpit_ms", 0))   # the pen answers slowly, always
        if tarpit_ms > 0:
            for i in range(len(data)):
                w.write(data[i:i + 1])
                await w.drain()
                await asyncio.sleep(tarpit_ms / 1000)
        else:
            w.write(data)
            await w.drain()
        self.log.emit(event="send", sid=sid, len=len(data), sha256=hashlib.sha256(data).hexdigest())

    async def _handle(self, r: asyncio.StreamReader, w: asyncio.StreamWriter, spec: ServiceSpec):
        sid = uuid.uuid4().hex[:12]
        peer = w.get_extra_info("peername") or ("?", 0)
        local = w.get_extra_info("sockname") or ("?", 0)
        t0 = time.time()
        self.stats["sessions"] += 1
        if peer[0] in self.blocklist:
            self.stats["blocked_userspace"] = self.stats.get("blocked_userspace", 0) + 1
            self.log.emit(event="blocked_userspace", sid=sid, service=spec.name, src_ip=peer[0], src_port=peer[1],
                          dst_ip=local[0], dst_port=local[1], mechanism="userspace gate: RST on accept")
            _rst_abort(w)
            return
        role = spec.role
        if role == "bait" and peer[0] in self.steer:
            role = "mirror-userspace"
        self._live[sid] = {"w": w, "src_ip": peer[0], "dst_port": local[1], "service": spec.name, "role": role,
                           "t0": t0, "bytes_in": 0, "killed": False,
                           "mirror_tarpit_ms": spec.tarpit_ms if spec.role == "mirror" else (25 if role != "bait" else 0)}
        self.log.emit(event="open", sid=sid, service=spec.name, src_ip=peer[0], src_port=peer[1],
                      dst_ip=local[0], dst_port=local[1], role=role)
        budget = [MAX_SESSION_BYTES]
        try:
            await getattr(self, f"_svc_{spec.name}", self._svc_raw)(r, w, sid, spec, budget)
        except (ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            killed = self._live.pop(sid, {}).get("killed", False)
            self.log.emit(event="close", sid=sid, duration_s=round(time.time() - t0, 3),
                          bytes_left=budget[0], killed=killed)
            if not killed:
                try:
                    w.close()
                    await w.wait_closed()
                except ConnectionError:
                    pass

    # ---- bait services ------------------------------------------------------------
    async def _svc_ssh(self, r, w, sid, spec, budget):
        await self._send(w, sid, SSH_BANNER, spec.tarpit_ms)
        while await self._read(r, sid, budget):
            pass  # record client banner + KEX attempt; never complete a handshake

    async def _svc_http(self, r, w, sid, spec, budget):
        req = await self._read(r, sid, budget)
        if not req:
            return
        line = req.split(b"\r\n", 1)[0]
        status = b"200 OK" if line.startswith(b"GET / ") else b"404 Not Found"
        body = HTTP_BODY if status.startswith(b"200") else b"<html><body><h1>404 Not Found</h1></body></html>\n"
        hdr = b"HTTP/1.1 " + status + b"\r\nServer: nginx/1.24.0\r\nContent-Type: text/html\r\nContent-Length: " + \
            str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n"
        await self._send(w, sid, hdr + body, spec.tarpit_ms)

    async def _svc_redis(self, r, w, sid, spec, budget):
        while True:
            data = await self._read(r, sid, budget)
            if not data:
                return
            reply = b"-ERR invalid password\r\n" if b"AUTH" in data.upper() else b"-NOAUTH Authentication required.\r\n"
            await self._send(w, sid, reply)

    async def _svc_docker(self, r, w, sid, spec, budget):
        req = await self._read(r, sid, budget)
        if not req:
            return
        path = req.split(b" ", 2)[1] if req.count(b" ") >= 2 else b"/"
        if path.endswith(b"/version"):
            body, status = DOCKER_VERSION, b"200 OK"
        elif path.endswith(b"/_ping"):
            body, status = b"OK", b"200 OK"
        else:
            # never create/exec anything: a plausible refusal keeps the request on record
            body, status = b'{"message":"page not found"}', b"404 Not Found"
        hdr = b"HTTP/1.1 " + status + b"\r\nApi-Version: 1.43\r\nContent-Type: application/json\r\nServer: Docker/24.0.7 (linux)\r\nContent-Length: " + \
            str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n"
        await self._send(w, sid, hdr + body)

    async def _svc_telnet(self, r, w, sid, spec, budget):
        await self._send(w, sid, b"\r\nUbuntu 22.04.3 LTS\r\nlogin: ", spec.tarpit_ms)
        user = await self._read(r, sid, budget)
        if not user:
            return
        await self._send(w, sid, b"Password: ")
        pw = await self._read(r, sid, budget)
        if pw:
            self.log.emit(event="cred_attempt", sid=sid, service="telnet",
                          user=user.strip().decode("utf8", "replace")[:64],
                          password_sha256=hashlib.sha256(pw.strip()).hexdigest())
            await self._send(w, sid, b"\r\nLogin incorrect\r\n")

    async def _svc_raw(self, r, w, sid, spec, budget):
        while await self._read(r, sid, budget):
            pass


def read_session_log(path: str | Path) -> list[dict]:
    return [json.loads(l) for l in Path(path).read_text("utf8").splitlines() if l.strip()]
