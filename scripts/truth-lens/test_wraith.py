"""WRAITH low-signature gears (offline; loopback-only probes; protected ports never touched)."""
import socket
import threading
import unittest

import glyph_private as P
import wraith as W

SS = """LISTEN 0 511 127.0.0.1:3100 0.0.0.0:* users:(("node",pid=1,fd=3))
LISTEN 0 4096 0.0.0.0:8790 0.0.0.0:*
LISTEN 0 128 *:1337 *:* users:(("node",pid=2,fd=4))
LISTEN 0 128 [::1]:5432 [::]:*
"""


class TestWraith(unittest.TestCase):
    def test_parse_ss_exposure(self):
        ls = W.parse_ss(SS)
        self.assertEqual([(l.port, l.exposure) for l in ls],
                         [(3100, "LOOPBACK"), (8790, "ALL_INTERFACES"), (1337, "ALL_INTERFACES"), (5432, "LOOPBACK")])
        self.assertEqual(ls[0].process, "node")

    def test_banner_audit_and_scrub(self):
        loud = W.banner_audit("HTTP/1.1 200 OK\r\nX-Powered-By: Next.js\r\nServer: uvicorn/0.30.1\r\n\r\n<title>Singularity Command Hub</title>")
        self.assertTrue(loud["loud"])
        self.assertEqual(set(loud["markers"]), {"framework", "product", "version"})
        self.assertFalse(W.banner_audit("HTTP/1.1 404 Not Found\r\nServer: nginx\r\n\r\n")["loud"])
        h = W.scrub_headers({"X-Powered-By": "Next.js", "server": "uvicorn/0.30", "Content-Type": "text/html"})
        self.assertEqual(h, {"Content-Type": "text/html", "Server": "nginx"})
        self.assertFalse(W.banner_audit(" ".join(f"{k}: {v}" for k, v in W.quiet_headers().items()))["loud"])

    def test_self_scan_loopback_only_and_skips_protected(self):
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        port = srv.getsockname()[1]

        def serve():
            c, _ = srv.accept()
            c.sendall(b"SSH-2.0-CommandHub_1.0\r\n")
            c.close()
        t = threading.Thread(target=serve, daemon=True)
        t.start()
        r = W.self_scan("127.0.0.1", [port, 3140, 8790, 8791])
        self.assertEqual(r["probed"], 1)
        self.assertEqual(r["loud_ports"], [port])
        srv.close()
        self.assertIn("refused", W.self_scan("192.0.2.10", [80]))

    def test_breathe_duty_cycle(self):
        slept = []

        def work():
            for i in range(400000):
                yield i * i
        out, st = W.breathe(work(), duty=0.25, slice_s=0.002, sleep=slept.append)
        self.assertEqual(len(out), 400000)
        self.assertGreater(st.slices, 10)
        self.assertAlmostEqual(st.duty, 0.25, delta=0.08)
        _, st2 = W.breathe(iter(range(600000)), duty=0.5, slice_s=0.0005, max_load=0.5,
                           load_fn=iter([0.9, 0.9] + [0.1] * 10**6).__next__, sleep=lambda s: None)
        self.assertGreaterEqual(st2.yielded_for_load, 1)
        with self.assertRaises(ValueError):
            W.breathe(iter([]), duty=0)

    def test_emission_gate_quiet_until_attested(self):
        g = W.EmissionGate("hub.local")
        self.assertTrue(g.allows("error"))
        self.assertFalse(g.allows("beacon"))
        self.assertFalse(g.allows("log"))
        pri, ini = P.PriestGate(bytes(32)).issue("AXIOS"), P.PriestGate(bytes(32)).issue("SQUAD:A")
        forged = P.attest(P.PriestGate(bytes(range(32))).issue("AXIOS"), "observe", "hub.local", "observe")
        self.assertFalse(g.open_with(forged, ini)["ok"])
        self.assertFalse(g.allows("gui"))
        self.assertFalse(g.open_with(P.attest(pri, "engagement", "hub.local", "observe"), ini)["ok"])   # wrong op
        self.assertTrue(g.open_with(P.attest(pri, "observe", "hub.local", "observe"), ini)["ok"])
        self.assertTrue(g.allows("beacon"))
        g.close("SILENT")
        self.assertFalse(g.allows("error"))
        self.assertTrue(g.allows("audit"))
        self.assertEqual([a["event"] for a in g.audit], ["open", "open", "open", "close"])

    def test_among_them_audit_readonly(self):
        r = W.among_them_audit(extra_paths=["/opt/singularity-command-hub", "/srv/app"])
        self.assertEqual(r["loud_paths"], ["/opt/singularity-command-hub"])
        self.assertIn("audit only", r["note"])


if __name__ == "__main__":
    unittest.main()
