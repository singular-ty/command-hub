"""Tests for the engagement-gated honeypot + DPI lab. Offline; no third-party hosts.

The DPI fixture is a REAL capture (lab_visitor playbook vs our honeypot inside an isolated
user+network namespace on 2026-11-23); see fixtures/README.md for provenance + hashes.
"""
from __future__ import annotations

import ast
import asyncio
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import dpi  # noqa: E402
import evidence  # noqa: E402
import honeypot  # noqa: E402
import ladder  # noqa: E402
import lab_visitor  # noqa: E402
import pcapio  # noqa: E402

FIXTURE = HERE / "fixtures" / "lab-capture-2026-11-23.pcap"


def _iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


class LadderTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        now = datetime.now(timezone.utc)
        self.scope = ladder.create_scope(name="t", authorization_ref="SOW-1", authorized_targets=["10.9.0.0", "lab-netns"],
                                         operator_identity="op", starts_at=_iso(now - timedelta(hours=1)),
                                         ends_at=_iso(now + timedelta(hours=1)), active=True, root=self.root)
        self.att = f"authorized under scope {self.scope['id']}"

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def chk(self, **kw):
        base = dict(capability="offsec.honeypot_dpi.t", scope_id=self.scope["id"], target="lab-netns",
                    attestation=self.att, stage1_enabled=True, root=self.root)
        base.update(kw)
        return ladder.check_ladder(**base)

    def test_stage1_locked_by_default(self):
        os.environ.pop(ladder.STAGE1_ENV, None)
        c = self.chk(stage1_enabled=None)
        self.assertEqual((c.allowed, c.stage), (False, 1))

    def test_stage2_refusals(self):
        self.assertEqual(self.chk(scope_id=None).reason.split(":")[0], "stage2_no_scope")
        self.assertEqual(self.chk(target="8.8.8.8").reason.split(":")[0], "stage2_target_not_in_scope")
        past = ladder.create_scope(name="old", authorization_ref="x", authorized_targets=["lab-netns"], operator_identity="op",
                                   starts_at="2020-01-01T00:00:00Z", ends_at="2020-01-02T00:00:00Z", active=True, root=self.root)
        self.assertEqual(self.chk(scope_id=past["id"]).reason.split(":")[0], "stage2_out_of_window")
        inactive = ladder.create_scope(name="off", authorization_ref="x", authorized_targets=["lab-netns"], operator_identity="op",
                                       starts_at=self.scope["startsAt"], ends_at=self.scope["endsAt"], root=self.root)
        self.assertEqual(self.chk(scope_id=inactive["id"]).reason.split(":")[0], "stage2_scope_inactive")

    def test_stage3_attestation_and_allow(self):
        self.assertEqual(self.chk(attestation="").stage, 3)
        self.assertFalse(self.chk(attestation="yes do it").allowed)
        self.assertTrue(self.chk().allowed)

    def test_create_scope_validation(self):
        with self.assertRaises(ValueError):
            ladder.create_scope(name="x", authorization_ref="", authorized_targets=["a"], operator_identity="o",
                                starts_at=self.scope["startsAt"], ends_at=self.scope["endsAt"], root=self.root)
        with self.assertRaises(ValueError):
            ladder.create_scope(name="x", authorization_ref="r", authorized_targets=[], operator_identity="o",
                                starts_at=self.scope["startsAt"], ends_at=self.scope["endsAt"], root=self.root)

    def test_audit_chain_and_tamper(self):
        for t in ("lab-netns", "8.8.8.8"):
            ladder.enforce(capability="c", scope_id=self.scope["id"], target=t, attestation=self.att,
                           stage1_enabled=True, root=self.root)
        ok, n, _ = ladder.verify_audit_chain(self.root)
        self.assertTrue(ok)
        self.assertEqual(n, 2)
        f = ladder.audit_file(self.root)
        f.write_text(f.read_text().replace('"allowed":false', '"allowed":true'))
        self.assertFalse(ladder.verify_audit_chain(self.root)[0])

    @unittest.skipUnless(shutil.which("node"), "node not installed")
    def test_audit_hash_matches_ts_json_stringify(self):
        """The TS appendAudit() hashes sha256(prevHash + JSON.stringify(base)); prove we match."""
        e = ladder.append_audit(scope_id=None, capability="c", target="lab-netns", attestation="ä ✓ \"q\"",
                                allowed=False, reason="stage1_locked: x", root=self.root)
        base = {k: v for k, v in e.items() if k != "hash"}
        js = ("const c=require('crypto');const b=JSON.parse(process.argv[1]);"
              "process.stdout.write(c.createHash('sha256').update(b.prevHash+JSON.stringify(b)).digest('hex'))")
        out = subprocess.run(["node", "-e", js, json.dumps(base, ensure_ascii=False)], capture_output=True, text=True, check=True)
        self.assertEqual(out.stdout, e["hash"])


class BindGuardTests(unittest.TestCase):
    def test_reserved_ports_refused_everywhere(self):
        for p in (3140, 8790, 8791):
            self.assertFalse(honeypot.bind_allowed("127.0.0.1", p, isolated=True)[0])
            self.assertFalse(honeypot.bind_allowed("127.0.0.1", p, isolated=False)[0])

    def test_host_stack_loopback_only(self):
        self.assertFalse(honeypot.bind_allowed("0.0.0.0", 2222, isolated=False)[0])
        self.assertFalse(honeypot.bind_allowed("172.30.0.2", 2222, isolated=False)[0])
        self.assertFalse(honeypot.bind_allowed("localhost", 2222, isolated=False)[0])
        self.assertTrue(honeypot.bind_allowed("127.0.0.1", 2222, isolated=False)[0])
        self.assertTrue(honeypot.bind_allowed("::1", 2222, isolated=False)[0])

    def test_real_host_services_untouchable_outside_netns(self):
        for p in (2375, 2376, 11434):
            self.assertFalse(honeypot.bind_allowed("127.0.0.1", p, isolated=False)[0])
        self.assertTrue(honeypot.bind_allowed("0.0.0.0", 2375, isolated=True)[0])

    def test_lab_visitor_refuses_outside_netns_and_non_loopback(self):
        if not honeypot.in_isolated_netns():
            with self.assertRaises(lab_visitor.LabOnly):
                lab_visitor.syn_sweep("127.0.0.1", [9])
        with self.assertRaises((lab_visitor.LabOnly, ValueError)):
            lab_visitor._guard("192.0.2.10")


class NoOutboundInvariant(unittest.TestCase):
    """No-hack-back, enforced structurally: the defensive modules contain no outbound calls."""
    BANNED_ATTRS = {"connect", "connect_ex", "create_connection", "open_connection", "sendto", "getaddrinfo", "gethostbyname"}
    BANNED_IMPORTS = {"urllib", "http", "requests", "httpx", "aiohttp", "ftplib", "smtplib", "paramiko", "telnetlib"}

    def test_modules(self):
        for mod in ("honeypot.py", "dpi.py", "evidence.py", "pcapio.py", "ladder.py", "sentinel.py", "referral.py"):
            tree = ast.parse((HERE / mod).read_text())
            for node in ast.walk(tree):
                if isinstance(node, ast.Attribute):
                    self.assertNotIn(node.attr, self.BANNED_ATTRS, f"{mod}: .{node.attr}")
                if isinstance(node, (ast.Import, ast.ImportFrom)):
                    names = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""]
                    for n in names:
                        self.assertNotIn(n.split(".")[0], self.BANNED_IMPORTS, f"{mod}: import {n}")


class HoneypotLoopbackTests(unittest.TestCase):
    """Real asyncio listener on host loopback, ephemeral ports; the test client is in-process."""

    def _run(self, name, exchange, tarpit_ms=0):
        log = Path(tempfile.mkdtemp()) / "s.jsonl"

        async def go():
            probe = socket.socket(); probe.bind(("127.0.0.1", 0)); port = probe.getsockname()[1]; probe.close()
            hp = await honeypot.Honeypot([honeypot.ServiceSpec(name, port, "127.0.0.1", tarpit_ms)], log, isolated=False).start()
            r, w = await asyncio.open_connection("127.0.0.1", port)
            got = await exchange(r, w)
            w.close()
            await asyncio.sleep(0.15)
            await hp.stop()
            return got
        got = asyncio.run(go())
        return got, honeypot.read_session_log(log)

    def test_docker_lure_never_creates(self):
        async def ex(r, w):
            w.write(b"POST /v1.43/containers/create HTTP/1.1\r\nHost: x\r\n\r\n{}")
            await w.drain()
            return await r.read(4096)
        got, events = self._run("docker", ex)
        self.assertIn(b"404", got.split(b"\r\n")[0])
        kinds = [e["event"] for e in events]
        for k in ("listen", "open", "recv", "send", "close", "stopped"):
            self.assertIn(k, kinds)
        opened = next(e for e in events if e["event"] == "open")
        self.assertEqual(opened["src_ip"], "127.0.0.1")
        recv = next(e for e in events if e["event"] == "recv")
        self.assertIn("containers/create", __import__("base64").b64decode(recv["b64"]).decode())

    def test_docker_version_and_http(self):
        async def ex(r, w):
            w.write(b"GET /version HTTP/1.1\r\n\r\n"); await w.drain()
            return await r.read(4096)
        got, _ = self._run("docker", ex)
        self.assertIn(b'"ApiVersion"', got)
        async def ex2(r, w):
            w.write(b"GET / HTTP/1.1\r\n\r\n"); await w.drain()
            return await r.read(4096)
        got, _ = self._run("http", ex2)
        self.assertTrue(got.startswith(b"HTTP/1.1 200") and b"nginx" in got)

    def test_telnet_cred_attempt_logged_hashed(self):
        async def ex(r, w):
            await r.readuntil(b"login: "); w.write(b"admin\r\n"); await w.drain()
            await r.readuntil(b"Password: "); w.write(b"s3cret\r\n"); await w.drain()
            return await r.read(100)
        got, events = self._run("telnet", ex)
        self.assertIn(b"Login incorrect", got)
        ca = next(e for e in events if e["event"] == "cred_attempt")
        self.assertEqual(ca["user"], "admin")
        self.assertEqual(len(ca["password_sha256"]), 64)
        self.assertNotIn("s3cret", json.dumps(ca))

    def test_tarpit_drips_banner(self):
        async def ex(r, w):
            t0 = time.time()
            data = await r.readuntil(b"\r\n")
            return data, time.time() - t0
        (data, dt), _ = self._run("ssh", ex, tarpit_ms=20)
        self.assertEqual(data, honeypot.SSH_BANNER)
        self.assertGreater(dt, len(honeypot.SSH_BANNER) * 0.02 * 0.8)

    def test_refused_bind_raises(self):
        async def go():
            await honeypot.Honeypot([honeypot.ServiceSpec("raw", 8790)], Path(tempfile.mkdtemp()) / "l", isolated=False).start()
        with self.assertRaises(PermissionError):
            asyncio.run(go())


def _eth_ipv4_udp(src, dst, sport, dport, payload):
    udp = struct.pack("!HHHH", sport, dport, 8 + len(payload), 0) + payload
    ip = struct.pack("!BBHHHBBH4s4s", 0x45, 0, 20 + len(udp), 0, 0, 64, 17, 0,
                     socket.inet_aton(src), socket.inet_aton(dst))
    return b"\x00" * 12 + b"\x08\x00" + ip + udp


def _eth_ipv6_tcp(src, dst, sport, dport, flags, seq, payload):
    tcp = struct.pack("!HHIIBBHHH", sport, dport, seq, 0, 5 << 4, flags, 65535, 0, 0) + payload
    ip = struct.pack("!IHBB16s16s", 6 << 28, len(tcp), 6, 64, socket.inet_pton(socket.AF_INET6, src),
                     socket.inet_pton(socket.AF_INET6, dst))
    return b"\x00" * 12 + b"\x86\xdd" + ip + tcp


class PcapDpiTests(unittest.TestCase):
    def test_pcap_roundtrip(self):
        p = Path(tempfile.mkdtemp()) / "t.pcap"
        w = pcapio.PcapWriter(p)
        w.write(b"\x01" * 60, ts=1700000000.25)
        w.write(b"\x02" * 70, ts=1700000001.5)
        w.close()
        lt, frames = pcapio.read_pcap(p)
        self.assertEqual(lt, 1)
        self.assertEqual([len(f.data) for f in frames], [60, 70])
        self.assertAlmostEqual(frames[0].ts, 1700000000.25, places=5)
        with self.assertRaises(ValueError):
            bad = p.with_suffix(".bad"); bad.write_bytes(b"\x00" * 30); pcapio.read_pcap(bad)

    def test_parser_ipv6_tcp_and_udp_dns(self):
        q = b"\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00" + b"\x02c2\x07example\x07invalid\x00" + b"\x00\x01\x00\x01"
        p = Path(tempfile.mkdtemp()) / "v.pcap"
        w = pcapio.PcapWriter(p)
        w.write(_eth_ipv4_udp("10.9.0.5", "10.9.0.1", 40000, 53, q))
        w.write(_eth_ipv6_tcp("fd00::5", "fd00::1", 40001, 80, 0x02, 100, b""))
        w.write(_eth_ipv6_tcp("fd00::5", "fd00::1", 40001, 80, 0x18, 101,
                              b"GET /x HTTP/1.1\r\nUser-Agent: masscan/1.3\r\n\r\n"))
        w.close()
        r = dpi.analyze(p)
        kinds = {f["kind"]: f for f in r["flows"]}
        self.assertEqual(kinds["dns"]["meta"]["qname"], "c2.example.invalid")
        self.assertEqual(kinds["http"]["client"], "fd00::5:40001")
        self.assertIn("DPI-002", [f["rule"] for f in r["findings"]])

    def test_retransmit_dedupe(self):
        p = Path(tempfile.mkdtemp()) / "r.pcap"
        w = pcapio.PcapWriter(p)
        seg = b"GET / HTTP/1.1\r\n\r\n"
        w.write(_eth_ipv6_tcp("fd00::5", "fd00::1", 40002, 80, 0x02, 1, b""))
        for _ in range(3):
            w.write(_eth_ipv6_tcp("fd00::5", "fd00::1", 40002, 80, 0x18, 2, seg))
        w.close()
        self.assertEqual(dpi.analyze(p)["flows"][0]["bytes_c2s"], len(seg))

    def test_real_lab_capture_fixture(self):
        r = dpi.analyze(FIXTURE)
        rules = {f["rule"] for f in r["findings"]}
        self.assertTrue({"DPI-001", "DPI-002", "DPI-003", "DPI-003a", "DPI-004", "DPI-005", "DPI-006", "DPI-007", "DPI-008"} <= rules, rules)
        self.assertEqual(r["iocs"]["sni"], ["c2.example.invalid"])
        self.assertIn("stratum+tcp://pool.example.invalid:3333", r["iocs"]["urls"])
        self.assertIn("hxxp://payload[.]example[.]invalid/x[.]sh", r["iocs_defanged"]["urls"])
        kinds = {f["kind"] for f in r["flows"]}
        self.assertTrue({"ssh", "http", "docker-api", "redis", "telnet", "tls"} <= kinds, kinds)
        md = dpi.render_markdown(r)
        self.assertIn("Signatures, not proof of intent", md)


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.out = Path(tempfile.mkdtemp())
        self.b = evidence.build_bundle(self.out, artifacts=[FIXTURE], analysis={"r.json": "{}"},
                                       scope_id="scope-x", operator="op", case_ref="T-1")

    def test_verify_ok_then_tamper_original(self):
        self.assertTrue(evidence.record_verification(self.b, "op")["ok"])
        pc = self.b / "original" / FIXTURE.name
        data = bytearray(pc.read_bytes()); data[100] ^= 0xFF; pc.write_bytes(bytes(data))
        res = evidence.verify_bundle(self.b)
        self.assertFalse(res["ok"])
        self.assertTrue(any("hash mismatch" in p for p in res["problems"]))

    def test_tamper_manifest_added_file_custody(self):
        m = self.b / "manifest.json"
        m.write_text(m.read_text().replace('"operator": "op"', '"operator": "someone-else"'))
        self.assertIn("manifest.json changed after sealing", evidence.verify_bundle(self.b)["problems"])
        b2 = evidence.build_bundle(self.out, artifacts=[FIXTURE], analysis={}, scope_id=None, operator="op")
        (b2 / "analysis" / "planted.txt").write_text("x")
        self.assertTrue(any("unlisted" in p for p in evidence.verify_bundle(b2)["problems"]))
        b3 = evidence.build_bundle(self.out, artifacts=[FIXTURE], analysis={}, scope_id=None, operator="op")
        c = b3 / "custody.jsonl"
        c.write_text(c.read_text().replace('"actor":"op"', '"actor":"mallory"', 1))
        self.assertTrue(any("custody chain" in p for p in evidence.verify_bundle(b3)["problems"]))

    def test_hmac_seal(self):
        os.environ["OFFSEC_EVIDENCE_KEY"] = "k1"
        try:
            b = evidence.build_bundle(self.out, artifacts=[FIXTURE], analysis={}, scope_id=None, operator="op")
            self.assertTrue(evidence.verify_bundle(b)["ok"])
            os.environ["OFFSEC_EVIDENCE_KEY"] = "wrong"
            self.assertIn("HMAC seal mismatch", evidence.verify_bundle(b)["problems"])
        finally:
            os.environ.pop("OFFSEC_EVIDENCE_KEY", None)


def _netns_available() -> bool:
    return shutil.which("unshare") is not None and subprocess.run(["unshare", "-rn", "true"], capture_output=True).returncode == 0


@unittest.skipUnless(_netns_available(), "unprivileged user+net namespaces unavailable on this runner")
class FullLabSelftest(unittest.TestCase):
    def test_selftest_end_to_end(self):
        out = Path(tempfile.mkdtemp())
        env = {k: v for k, v in os.environ.items() if k not in (ladder.STAGE1_ENV, "_OFFSEC_IN_NETNS")}
        p = subprocess.run([sys.executable, str(HERE / "lab.py"), "--operator", "ci", "selftest", "--out", str(out)],
                           capture_output=True, text=True, env=env, timeout=90)
        self.assertEqual(p.returncode, 0, p.stderr[-2000:])
        s = json.loads(p.stdout)
        self.assertTrue(s["verify"]["ok"])
        self.assertTrue(s["audit_chain"][0])
        self.assertGreater(s["run"]["frames_captured"], 50)
        self.assertGreaterEqual(s["severity_counts"]["high"], 4)


class CliGateTests(unittest.TestCase):
    def test_analyze_blocked_without_ladder(self):
        env = {k: v for k, v in os.environ.items() if k != ladder.STAGE1_ENV}
        root = tempfile.mkdtemp()
        p = subprocess.run([sys.executable, str(HERE / "lab.py"), "--root", root, "analyze", str(FIXTURE),
                            "--out", tempfile.mkdtemp(), "--target", "lab-netns"], capture_output=True, text=True, env=env)
        self.assertEqual(p.returncode, 3)
        self.assertIn("stage1_locked", p.stderr)
        self.assertTrue(ladder.verify_audit_chain(root)[0])
        self.assertEqual(ladder.verify_audit_chain(root)[1], 1)  # the refusal itself is audited


if __name__ == "__main__":
    unittest.main()
