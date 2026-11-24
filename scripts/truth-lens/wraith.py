#!/usr/bin/env python3
"""WRAITH — empty-cup / low-signature gears for the Command Hub (docs/truth-lens/WRAITH_STEALTH.md).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. USER-ORIGINATED (msg t963u: Art of
War "hide among them", Bruce Lee water, Wu Wei, empty cup / Bindu); CO-DESIGNED + IMPLEMENTED by Grok Bot.

Honest frame: nothing here cloaks a machine. It REDUCES DETECTABLE SIDE-CHANNELS — what a mass scanner, a banner
grab, a process list or a load graph says about the box — so the hub reads as an ordinary quiet host to casual recon.
It does not stop an adversary with host access, a targeted APT, or anyone holding the keys.

Gears in this file (BUILT + tested):
  listener_inventory   what is listening, bound where (loopback vs every interface) — from `ss`, passive
  self_scan            AdversaryToolMirror: TCP connect + banner grab against THIS host only (loopback by default;
                       anything else needs the engagement ladder); never probes the protected live-hub ports
  banner_audit         flags identifying markers ("Command Hub", "X-Powered-By", framework names) in banners/headers
  quiet_headers        PortMimic helper: the minimal header set an ordinary web server sends (no product strings)
  breathe              ResourceBreathing: duty-cycles a heavy job (empty cup idle → fill → drain) and yields under load
  EmissionGate         ObserveOnlyMode: QUIET by default; full emissions (verbose logs, beacons, GUI noise) only with
                       a priest-signed AXA1 attestation for op "observe" (BeliefFrameShield / PriestGate)
  among_them_audit     AmongThem: scans process names / paths for names that announce a research suite (audit only)
DESIGNED only (documented, not built): CamouflageEgress beyond the existing ENGAGEMENT_ONLY ladder, deployed decoy
services, SPA (fwknop-style) for the hub's admin port.
"""

from __future__ import annotations

import ipaddress
import os
import re
import socket
import subprocess
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Iterable, Iterator, Optional

PROTECTED_PORTS = frozenset({3140, 8790, 8791})      # live hub + its services: never probed, never touched
LOUD_MARKERS = [
    ("product", r"command[\s_-]?hub|singular/?ty|singularity[\s_-]?defen[cs]e|truth[\s_-]?lens|axios\s*//|heimdall|axioglyph"),
    ("framework", r"x-powered-by|next\.js|werkzeug|uvicorn|gunicorn|express|django|flask|fastapi"),
    ("version", r"server:\s*\S+/\d+(\.\d+)+"),
    ("debug", r"traceback|stack trace|debug\s*=\s*true|__nextjs|webpack-hmr"),
]
_LOUD = [(n, re.compile(rx, re.I)) for n, rx in LOUD_MARKERS]


# ------------------------------------------------------------------ listener inventory (passive)
@dataclass
class Listener:
    proto: str
    addr: str
    port: int
    process: str = ""

    @property
    def exposure(self) -> str:
        a = self.addr.strip("[]")
        if a in ("*", "0.0.0.0", "::"):
            return "ALL_INTERFACES"
        try:
            return "LOOPBACK" if ipaddress.ip_address(a.split("%")[0]).is_loopback else "INTERFACE"
        except ValueError:
            return "UNKNOWN"


def parse_ss(text: str) -> list[Listener]:
    out = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 4 or not parts[0].upper().startswith(("LISTEN", "UNCONN")):
            continue
        local = parts[3]
        addr, _, port = local.rpartition(":")
        if not port.isdigit():
            continue
        proc = re.search(r'users:\(\("([^"]+)"', line)
        out.append(Listener("tcp", addr, int(port), proc.group(1) if proc else ""))
    return out


def listener_inventory() -> list[dict]:
    r = subprocess.run(["ss", "-ltnpH"], capture_output=True, text=True, timeout=10)
    return [{"addr": l.addr, "port": l.port, "process": l.process, "exposure": l.exposure,
             "protected": l.port in PROTECTED_PORTS} for l in parse_ss(r.stdout)]


# ------------------------------------------------------------------ banner audit + PortMimic helper
def banner_audit(text: str) -> dict:
    hits = sorted({n for n, rx in _LOUD if rx.search(text or "")})
    return {"loud": bool(hits), "markers": hits,
            "advice": "strip product/framework/version strings; answer like an ordinary idle server" if hits else "quiet"}


def quiet_headers(status: int = 404) -> dict:
    """What a plain web server says: no product token, no framework, no version."""
    return {"Server": "nginx", "Content-Type": "text/html", "Connection": "close",
            "X-Content-Type-Options": "nosniff"} | ({"Content-Length": "0"} if status in (204, 304) else {})


def scrub_headers(headers: dict) -> dict:
    """Drop identifying headers and genericise Server; used by hub middleware hooks (DESIGNED wiring)."""
    drop = {"x-powered-by", "x-nextjs-cache", "x-nextjs-prerender", "x-middleware-rewrite", "x-hub-version", "via"}
    out = {k: v for k, v in headers.items() if k.lower() not in drop}
    if "Server" in out or "server" in out:
        out.pop("server", None)
        out["Server"] = "nginx"
    return out


# ------------------------------------------------------------------ AdversaryToolMirror: self-scan
def _is_self(host: str) -> bool:
    try:
        return ipaddress.ip_address(socket.gethostbyname(host)).is_loopback
    except (OSError, ValueError):
        return False


def self_scan(host: str = "127.0.0.1", ports: Optional[Iterable[int]] = None, timeout: float = 0.4,
              gate=None) -> dict:
    """Connect-scan + banner grab of OUR OWN host, the way masscan/nmap would see it. Non-loopback targets require
    an allowed engagement GateResult (engagement.check_ladder). Protected live-hub ports are skipped, not probed."""
    if not _is_self(host) and not (gate is not None and getattr(gate, "allowed", False)):
        return {"host": host, "refused": "self_scan only probes loopback unless the engagement ladder allows the target"}
    ports = sorted(set(ports or [22, 80, 443, 3000, 3100, 5000, 8000, 8080, 8443, 11434]) - PROTECTED_PORTS)
    found = []
    for p in ports:
        s = socket.socket()
        s.settimeout(timeout)
        try:
            if s.connect_ex((host, p)) != 0:
                continue
            banner = b""
            try:
                banner = s.recv(256)
            except OSError:
                pass
            if not banner:
                try:
                    s.sendall(b"HEAD / HTTP/1.0\r\nHost: localhost\r\n\r\n")
                    banner = s.recv(1024)
                except OSError:
                    pass
            txt = banner.decode("latin-1", "replace")
            found.append({"port": p, "banner": txt[:300], **banner_audit(txt)})
        finally:
            s.close()
    return {"host": host, "probed": len(ports), "skipped_protected": sorted(PROTECTED_PORTS), "open": found,
            "loud_ports": [f["port"] for f in found if f["loud"]]}


# ------------------------------------------------------------------ ResourceBreathing (empty cup)
@dataclass
class BreathStats:
    slices: int = 0
    busy_s: float = 0.0
    rest_s: float = 0.0
    yielded_for_load: int = 0

    @property
    def duty(self) -> float:
        tot = self.busy_s + self.rest_s
        return self.busy_s / tot if tot else 0.0


def breathe(steps: Iterator, duty: float = 0.4, slice_s: float = 0.05, max_load: Optional[float] = None,
            load_fn: Callable[[], float] = lambda: os.getloadavg()[0] / (os.cpu_count() or 1),
            sleep: Callable[[float], None] = time.sleep) -> tuple[list, BreathStats]:
    """Run a generator of work units in slices, resting so busy/(busy+rest) ≈ duty. Empty cup: nothing runs until
    called; drain: returns as soon as the work ends. If max_load is set, rest an extra slice while host load per
    CPU is above it (so the job yields to the host instead of pinning it)."""
    if not 0 < duty <= 1:
        raise ValueError("duty must be in (0, 1]")
    out, st = [], BreathStats()
    it = iter(steps)
    done = False
    while not done:
        t0 = time.perf_counter()
        while time.perf_counter() - t0 < slice_s:
            try:
                out.append(next(it))
            except StopIteration:
                done = True
                break
        busy = time.perf_counter() - t0
        st.busy_s += busy
        st.slices += 1
        if done:
            break
        rest = busy * (1 - duty) / duty
        while max_load is not None and load_fn() > max_load:
            st.yielded_for_load += 1
            sleep(slice_s)
            st.rest_s += slice_s
            if st.yielded_for_load > 200:
                break
        sleep(rest)
        st.rest_s += rest
    return out, st


# ------------------------------------------------------------------ ObserveOnlyMode (EmissionGate)
LEVELS = ("SILENT", "QUIET", "FULL")


@dataclass
class EmissionGate:
    """Empty cup by default: QUIET (errors + audit only). FULL needs a priest-signed AXA1 token for op 'observe'
    bound to this host and scope. SILENT suppresses everything except the audit trail."""
    host: str
    scope: str = "observe"
    level: str = "QUIET"
    audit: list = field(default_factory=list)

    def open_with(self, token: str, keyring, now: Optional[float] = None) -> dict:
        import glyph_private as GP
        v = GP.verify_attestation(token, keyring, "observe", self.host, self.scope, now=now)
        self.level = "FULL" if v["ok"] else self.level
        self.audit.append({"at": time.time(), "event": "open", "ok": v["ok"], "reason": v["reason"]})
        return v

    def close(self, level: str = "QUIET"):
        if level not in LEVELS[:2]:
            raise ValueError("close to SILENT or QUIET")
        self.level = level
        self.audit.append({"at": time.time(), "event": "close", "level": level})

    def allows(self, kind: str) -> bool:
        """kind: error | audit | log | beacon | gui"""
        if kind == "audit":
            return True
        if self.level == "SILENT":
            return False
        if self.level == "QUIET":
            return kind == "error"
        return True


# ------------------------------------------------------------------ AmongThem (naming audit; read-only)
def among_them_audit(proc_root: Path = Path("/proc"), extra_paths: Iterable[str] = ()) -> dict:
    loud = []
    for d in proc_root.iterdir() if proc_root.exists() else []:
        if not d.name.isdigit():
            continue
        try:
            cmd = (d / "cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace").strip()
        except OSError:
            continue
        if cmd and banner_audit(cmd)["markers"] and "product" in banner_audit(cmd)["markers"]:
            loud.append({"pid": int(d.name), "cmd": cmd[:160]})
    paths = [p for p in extra_paths if banner_audit(p)["markers"]]
    return {"loud_processes": loud, "loud_paths": paths,
            "note": "audit only; renaming is an operator decision (never automatic). Process names are visible to "
                    "anyone with host access, so this matters for screenshots/ps over shoulder, not for remote scans."}


if __name__ == "__main__":
    import json
    import sys
    cmd = sys.argv[1] if len(sys.argv) > 1 else "inventory"
    if cmd == "inventory":
        print(json.dumps(listener_inventory(), indent=2))
    elif cmd == "selfscan":
        print(json.dumps(self_scan(), indent=2))
    elif cmd == "among":
        print(json.dumps(among_them_audit(), indent=2)[:6000])
