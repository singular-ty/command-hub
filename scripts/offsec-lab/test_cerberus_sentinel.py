"""Tests for Cerberus Sentinel + referral packets. Offline; no third-party hosts; real isolated-netns loops.

Run: python3 -m unittest -v test_cerberus_sentinel   (needs unprivileged user namespaces for FullLoop*)
"""
from __future__ import annotations

import ast
import asyncio
import base64
import glob
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import honeypot  # noqa: E402
import ladder  # noqa: E402
import referral  # noqa: E402
import sentinel as S  # noqa: E402

GP = S.GP


def _iso(dt):
    return dt.isoformat().replace("+00:00", "Z")


class CiCompletenessTests(unittest.TestCase):
    def test_no_silent_skip_in_ci(self):
        if os.environ.get("CERBERUS_REQUIRE_FULL") == "1":
            self.assertIsNotNone(GP, f"AXA1 verifier must load in CI: {S.GP_IMPORT_ERROR}")


class ChainedLogTests(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.p = self.d / "l.jsonl"

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def test_append_verify_and_language_neutral_hash(self):
        log = S.ChainedLog(self.p)
        log.append("a", x=1, f=0.5)
        log.append("b", y="§ 1030")
        v = S.ChainedLog.verify(self.p)
        self.assertTrue(v["ok"])
        self.assertEqual(v["entries"], 2)
        first = json.loads(self.p.read_text().splitlines()[0])
        self.assertEqual(first["hash"], hashlib.sha256(("genesis" + first["body"]).encode()).hexdigest())
        self.assertEqual(S.ChainedLog(self.p).n, 2)   # reopen continues the chain

    def test_tamper_and_break_detected(self):
        log = S.ChainedLog(self.p)
        for i in range(4):
            log.append("e", i=i)
        lines = self.p.read_text().splitlines()
        e = json.loads(lines[1])
        e["body"] = e["body"].replace('"i":1', '"i":9')
        self.p.write_text("\n".join([lines[0], json.dumps(e)] + lines[2:]) + "\n")
        self.assertIn("hash mismatch", S.ChainedLog.verify(self.p)["problems"][0])
        self.p.write_text("\n".join([lines[0]] + lines[2:]) + "\n")   # deleted entry
        self.assertIn("prevHash break", S.ChainedLog.verify(self.p)["problems"][0])


@unittest.skipIf(GP is None, f"glyph_private unavailable: {S.GP_IMPORT_ERROR}")
class GateTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        now = datetime.now(timezone.utc)
        self.scope = ladder.create_scope(name="t", authorization_ref="LAB", authorized_targets=["127.0.0.", "lab-netns"],
                                         operator_identity="op", starts_at=_iso(now - timedelta(hours=1)),
                                         ends_at=_iso(now + timedelta(hours=1)), active=True, root=self.root)
        self.master = os.urandom(32)
        self.signer, self.verifier = S.keyrings(self.master)
        self.ledger = S.ChainedLog(self.root / "ledger.jsonl")
        self.gate = S.ContainmentGate(ledger=self.ledger, scope_id=self.scope["id"], ring=self.verifier, root=self.root,
                                      stage1_enabled=True)

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def tok(self, op="block_source", target="127.0.0.9", ring=None, **kw):
        return GP.attest(ring or self.signer, f"cerberus.{op}", target, self.scope["id"], **kw)

    def test_valid_token_allowed_and_audited(self):
        g = self.gate.authorize("block_source", "127.0.0.9", self.tok())
        self.assertTrue(g["allowed"], g)
        self.assertEqual(g["signer"], "HEIMDALL")
        ok, n, _ = ladder.verify_audit_chain(self.root)
        self.assertTrue(ok)
        self.assertEqual(n, 1)

    def test_missing_token_is_dry_run(self):
        g = self.gate.authorize("isolate_source", "127.0.0.9", None)
        self.assertFalse(g["allowed"])
        self.assertEqual(g["decision"], "dry_run")

    def test_forged_expired_wrong_binding_replay_phrase_refused(self):
        other, _ = S.keyrings(os.urandom(32))
        cases = {
            "forged": self.tok(ring=other),
            "expired": self.tok(ttl_s=60, now=time.time() - 600),
            "wrong_target": self.tok(target="127.0.0.8"),
            "wrong_op": self.tok(op="isolate_source"),
            "typed_phrase": f"authorized under scope {self.scope['id']}",
            "garbage": "AXA1·nope·nope",
        }
        for name, t in cases.items():
            g = self.gate.authorize("block_source", "127.0.0.9", t)
            self.assertFalse(g["allowed"], name)
        t = self.tok()
        self.assertTrue(self.gate.authorize("block_source", "127.0.0.9", t)["allowed"])
        self.assertIn("replayed", self.gate.authorize("block_source", "127.0.0.9", t)["reason"])

    def test_signer_must_be_axios_or_heimdall(self):
        rogue = GP.PriestGate(self.master, roster={**GP.DEFAULT_ROSTER, "ROGUE": "priest"}).issue("ROGUE")
        g = self.gate.authorize("block_source", "127.0.0.9", self.tok(ring=rogue))
        self.assertFalse(g["allowed"])
        self.assertIn("not AXIOS/HEIMDALL", g["reason"])
        axios = GP.PriestGate(self.master).issue("AXIOS")
        self.assertTrue(self.gate.authorize("block_source", "127.0.0.9", self.tok(ring=axios))["allowed"])

    def test_hack_back_and_external_refused_even_with_valid_token(self):
        for op in ("hack_back", "counter_attack", "scan_source", "exploit", "made_up_op"):
            g = self.gate.authorize(op, "203.0.113.9", self.tok(op=op, target="203.0.113.9"))
            self.assertEqual(g["decision"], "hack_back_refused", op)
            self.assertIn("1030", g["reason"])
        for tgt in ("198.51.100.7", "10.0.0.5", "attacker.example", "192.168.1.20"):
            g = self.gate.authorize("block_source", tgt, self.tok(target=tgt))
            self.assertEqual(g["decision"], "out_of_scope_refused", tgt)
        kinds = [b["decision"] for b in S.ChainedLog.bodies(self.ledger.path)]
        self.assertEqual(kinds.count("hack_back_refused"), 5)
        self.assertTrue(S.ChainedLog.verify(self.ledger.path)["ok"])

    def test_ladder_still_applies(self):
        off = S.ContainmentGate(ledger=self.ledger, scope_id=self.scope["id"], ring=self.verifier, root=self.root,
                                stage1_enabled=False)
        self.assertIn("stage 1", off.authorize("block_source", "127.0.0.9", self.tok())["reason"])
        wrong_scope = S.ContainmentGate(ledger=self.ledger, scope_id="nope", ring=self.verifier, root=self.root, stage1_enabled=True)
        self.assertFalse(wrong_scope.authorize("block_source", "127.0.0.9", self.tok())["allowed"])

    def test_fail_closed_without_verifier(self):
        saved = S.GP
        try:
            S.GP = None
            self.assertIn("fail closed", self.gate.authorize("block_source", "127.0.0.9", self.tok())["reason"])
        finally:
            S.GP = saved
        nokey = S.ContainmentGate(ledger=self.ledger, scope_id=self.scope["id"], ring=None, root=self.root, stage1_enabled=True)
        self.assertIn("fail closed", nokey.authorize("block_source", "127.0.0.9", self.tok())["reason"])


class VaultDetectorTests(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.d, ignore_errors=True)

    def test_vault_rotate_rollback(self):
        v = S.CredentialVault("x")
        t0 = v.current()
        r = v.rotate()
        self.assertFalse(v.check(t0))
        self.assertTrue(v.check(v.current()))
        self.assertEqual(r["revoked_fp"], S.fingerprint(t0))
        self.assertEqual(v.known()[S.fingerprint(t0)], "revoked")
        t1 = v.current()
        v.rollback()
        self.assertTrue(v.check(t0))
        self.assertFalse(v.check(t1))
        self.assertFalse(v.rollback()["rolled_back"])

    def _ev(self, det, sid, src, port, payload: bytes, role="bait"):
        det.feed_event({"event": "open", "sid": sid, "src_ip": src, "dst_port": port, "service": "raw", "role": role})
        det.feed_event({"event": "recv", "sid": sid, "b64": base64.b64encode(payload).decode()})

    def test_stream_rules_leak_fingerprint_only_and_portscan(self):
        v = S.CredentialVault("lab-api")
        alerts, feed = S.ChainedLog(self.d / "a.jsonl"), S.ChainedLog(self.d / "f.jsonl")
        got = []
        det = S.StreamDetector(alerts, feed, [v], on_alert=got.append)
        self._ev(det, "s1", "127.0.0.5", 2375, b"POST /v1.43/containers/create HTTP/1.1\r\n\r\n")
        self._ev(det, "s1", "127.0.0.5", 2375, b"more")              # dedupe per (sid, rule)
        self._ev(det, "s2", "127.0.0.6", 8081, f"Authorization: Bearer {v.current()}\r\n".encode())
        for i, p in enumerate((1, 2, 3, 4, 5)):
            det.feed_event({"event": "open", "sid": f"p{i}", "src_ip": "127.0.0.7", "dst_port": p, "role": "bait"})
        det.feed_event({"event": "open", "sid": "m", "src_ip": "127.0.0.8", "dst_port": 9, "role": "mirror"})
        rules = [a["rule"] for a in got]
        self.assertEqual(rules.count("DPI-003"), 1)
        self.assertIn("CERB-LEAK", rules)
        self.assertIn("DPI-001", rules)
        raw = (self.d / "a.jsonl").read_text() + (self.d / "f.jsonl").read_text()
        self.assertNotIn(v.current(), raw, "raw lab token must never reach alerts/feed")
        self.assertIn(S.fingerprint(v.current()), raw)
        self.assertTrue(S.ChainedLog.verify(self.d / "f.jsonl")["ok"])

    def test_kernel_enforcement_refused_on_host_stack(self):
        if honeypot.in_isolated_netns():
            self.skipTest("running inside a netns")
        hp = honeypot.Honeypot([], self.d / "s.jsonl", isolated=False)
        with self.assertRaises(RuntimeError):
            S.Enforcer(hp, "kernel").probe()
        self.assertEqual(S.Enforcer(hp, "auto").probe()["mode"], "userspace")

    def test_host_export_skips_rolled_back(self):
        applied = [{"type": "redirect", "src": "127.0.0.2", "ports": {80: 20080}},
                   {"type": "reject", "src": "127.0.0.3"}, {"type": "reject", "src": "127.0.0.4", "rolled_back": True}]
        r = S.export_host_remediation(applied, self.d, check_with_nft=False)
        txt = (self.d / "host-remediation.nft").read_text()
        self.assertIn("127.0.0.3 meta l4proto tcp reject", txt)
        self.assertNotIn("saddr 127.0.0.4", txt)
        self.assertEqual(r["rolled_back_not_exported"], 1)
        self.assertFalse(r["applied_to_host"])
        self.assertIn("--reject-with tcp-reset", (self.d / "host-remediation.iptables").read_text())

    def test_referral_refuses_pii_shaped_entity_values(self):
        for bad in ("12-3456789", "123-45-6789", "123456789"):
            with self.assertRaises(ValueError):
                referral.check_no_pii({"tax_or_registration_ids": bad})
        referral.check_no_pii(dict(referral.PLACEHOLDERS))


class NoOutboundInvariantCerberus(unittest.TestCase):
    """Same structural no-hack-back check as test_honeypot_dpi.NoOutboundInvariant, for the new modules."""
    BANNED_ATTRS = {"connect", "connect_ex", "create_connection", "open_connection", "sendto", "getaddrinfo", "gethostbyname"}
    BANNED_IMPORTS = {"urllib", "http", "requests", "httpx", "aiohttp", "ftplib", "smtplib", "paramiko", "telnetlib", "socket"}

    def test_modules(self):
        for mod in ("sentinel.py", "referral.py"):
            tree = ast.parse((HERE / mod).read_text())
            for node in ast.walk(tree):
                if isinstance(node, ast.Attribute):
                    self.assertNotIn(node.attr, self.BANNED_ATTRS, f"{mod}: .{node.attr}")
                if isinstance(node, (ast.Import, ast.ImportFrom)):
                    names = [a.name for a in node.names] if isinstance(node, ast.Import) else [node.module or ""]
                    for n in names:
                        self.assertNotIn(n.split(".")[0], self.BANNED_IMPORTS, f"{mod}: import {n}")


def _selftest(mode: str) -> dict:
    out = Path(tempfile.mkdtemp(prefix=f"cerb-{mode}-"))
    p = subprocess.run([sys.executable, str(HERE / "sentinel.py"), "--operator", "ci", "selftest", "--out", str(out),
                        "--enforce", mode], capture_output=True, text=True, timeout=240)
    runs = glob.glob(str(out / "CSR-*" / "summary.json"))
    if not runs:
        raise AssertionError(f"selftest produced no run (rc={p.returncode}): {p.stderr[-1500:]}")
    return json.loads(Path(runs[0]).read_text()) | {"_rc": p.returncode, "_out": str(out)}


@unittest.skipIf(GP is None, f"glyph_private unavailable: {S.GP_IMPORT_ERROR}")
class FullLoopTests(unittest.TestCase):
    """The real loop in a fresh unshare -rn netns: bait + mirror pens, live detection, kernel or userspace
    enforcement, TCP RST kill, block + rollback, credential rotation with live 401, refusals, sealed referral."""

    @classmethod
    def setUpClass(cls):
        cls.auto = _selftest("auto")
        cls.user = _selftest("userspace")

    @classmethod
    def tearDownClass(cls):
        for r in (cls.auto, cls.user):
            shutil.rmtree(r["_out"], ignore_errors=True)

    def test_every_check_passes_both_backends(self):
        for r in (self.auto, self.user):
            self.assertEqual({k: v for k, v in r["checks"].items() if not v}, {}, r["enforcement"])
            self.assertEqual(r["_rc"], 0)
            self.assertTrue(r["all_checks_pass"])
        self.assertEqual(self.user["enforcement"]["mode"], "userspace")
        self.assertIn(self.auto["enforcement"]["mode"], ("kernel-nft", "userspace"))

    def test_measured_results(self):
        r = self.auto
        self.assertGreater(r["frames_captured"], 100)
        self.assertTrue({"DPI-001", "DPI-003", "DPI-004", "CERB-LEAK"} <= set(r["alert_rules"]))
        P = r["phases"]
        self.assertEqual(P["0_unarmed_dry_run"]["mutations"], 0)
        self.assertIn(P["1_portscan_mirror"]["post_isolation_connection"]["role"], ("mirror", "mirror-userspace"))
        self.assertEqual(P["2_session_kill"]["visitor_saw"]["outcome"], "reset")
        self.assertGreater(P["2_session_kill"]["kill"]["bytes_in_before_kill"], 0)
        L = P["4_credential_leak"]
        self.assertEqual((L["protected_before"], L["old_token_after_rotation"], L["rotated_token"]), (200, 401, 200))
        self.assertEqual(L["old_token_final"], 401)
        for k, v in P["5_refusals"].items():
            self.assertFalse(v["executed"], k)
        if r["enforcement"]["mode"] == "kernel-nft":
            self.assertEqual(P["3_block_rollback"]["while_blocked"]["outcome"], "refused")   # kernel RST to SYN
            self.assertTrue(P["3_block_rollback"]["rollback"]["undo"]["verified_absent"])
            self.assertTrue(r["host_remediation"]["nft_check"].startswith("ok"))

    def test_referral_packet_verifies_and_detects_single_byte_tamper(self):
        pkt = Path(self.auto["referral"])
        self.assertTrue(referral.verify_referral_packet(pkt)["ok"])
        packet = json.loads((pkt / "referral_packet.json").read_text())
        self.assertEqual(packet["entity"]["organization_name"], "<ORGANIZATION_NAME>")
        self.assertTrue(any(f["status"] == "requires-human" for f in packet["fre_checklist"]))
        self.assertTrue(packet["integrity"]["containment_ledger"]["ok"])
        self.assertTrue(any(row["technique"] == "T1078" for row in packet["attack_matrix"]))
        brief = (pkt / "REFERRAL_BRIEF.md").read_text()
        self.assertIn("18 U.S.C. § 1030", brief)
        for name, res in referral.tamper_selfcheck(pkt).items():
            self.assertFalse(res["ok"], name)
        tmp = Path(tempfile.mkdtemp()) / "p"
        shutil.copytree(pkt, tmp)
        (tmp / "attachments" / "extra.txt").write_text("x")
        self.assertIn("unlisted attachment added attachments/extra.txt", referral.verify_referral_packet(tmp)["problems"])
        shutil.rmtree(tmp.parent)

    def test_raw_lab_token_never_in_ledgers(self):
        run = Path(self.auto["referral"]).parent
        led = (run / "containment-ledger.jsonl").read_text() + (run / "alerts.jsonl").read_text() + (run / "heimdall-feed.jsonl").read_text()
        for a in self.auto["phases"]["4_credential_leak"]["leak_alert"]:
            self.assertIn(a["credential_fp"], led)
        self.assertIsNone(__import__("re").search(r"Bearer [A-Za-z0-9_\-]{32,}", led))

    def test_cli_verify_ledger_and_export(self):
        run = Path(self.auto["referral"]).parent
        v = subprocess.run([sys.executable, str(HERE / "sentinel.py"), "verify-ledger", str(run / "containment-ledger.jsonl")],
                           capture_output=True, text=True)
        self.assertEqual(v.returncode, 0, v.stdout)
        dest = Path(tempfile.mkdtemp())
        e = subprocess.run([sys.executable, str(HERE / "sentinel.py"), "export", str(run), "--out", str(dest), "--no-work"],
                           capture_output=True, text=True)
        self.assertEqual(e.returncode, 0, e.stdout + e.stderr)
        self.assertTrue((dest / run.name / "referral" / "referral_packet.json").exists())
        self.assertFalse((dest / run.name / "work").exists())
        shutil.rmtree(dest)


if __name__ == "__main__":
    unittest.main()
