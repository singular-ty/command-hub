"""Offline tests for INTERRUPTION_WATCH and the Retry-After cap (no network)."""
import datetime as dt
import http.server
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path

import interrupt_watch as iw
import session


class _H(http.server.BaseHTTPRequestHandler):
    hits = 0

    def do_GET(self):  # noqa: N802
        _H.hits += 1
        self.send_response(429)
        self.send_header("Retry-After", "39600")  # the ~11 h OpenAlex budget reset seen on Nov 23
        self.end_headers()

    def log_message(self, *a):
        pass


class RetryAfterCap(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = http.server.HTTPServer(("127.0.0.1", 0), _H)
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.url = f"http://127.0.0.1:{cls.srv.server_address[1]}/x"

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def setUp(self):
        session._PARKED.clear()
        session._LIMITER._next.clear()  # earlier tests parked 127.0.0.1 for 11 h in the limiter too
        _H.hits = 0
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["TRUTH_LENS_INTERRUPT_LOG"] = str(Path(self.tmp.name) / "http.jsonl")

    def tearDown(self):
        os.environ.pop("TRUTH_LENS_INTERRUPT_LOG", None)
        self.tmp.cleanup()

    def test_long_retry_after_is_not_slept(self):
        s = session.new_session()
        t0 = time.monotonic()
        r = session.request(s, "GET", self.url, gap=0.0, max_retry_after=5)
        self.assertLess(time.monotonic() - t0, 3.0)
        self.assertEqual(r.status_code, 429)
        self.assertEqual(_H.hits, 1)

    def test_parked_host_gets_no_new_requests(self):
        s = session.new_session()
        session.request(s, "GET", self.url, gap=0.0, max_retry_after=5)
        r2 = session.request(s, "GET", self.url, gap=0.0, max_retry_after=5)
        self.assertEqual(r2.status_code, 429)
        self.assertEqual(_H.hits, 1, "second call must be answered locally, honoring the server's Retry-After")
        types = [json.loads(l)["type"] for l in Path(os.environ["TRUTH_LENS_INTERRUPT_LOG"]).read_text().splitlines()]
        self.assertEqual(types, ["http_status", "http_parked", "http_parked_skip"])

    def test_uncapped_would_stall(self):
        # The pre-fix behaviour: with no cap the request sleeps the full Retry-After. Prove it blocks.
        s = session.new_session()
        th = threading.Thread(target=lambda: session.request(s, "GET", self.url, gap=0.0, retries_on_429=1, max_retry_after=1e9), daemon=True)
        th.start()
        th.join(1.5)
        self.assertTrue(th.is_alive(), "uncapped Retry-After should still be sleeping")


class Classify(unittest.TestCase):
    def test_structured(self):
        self.assertEqual(iw.classify({"http_status": 429})["cause"], "EXTERNAL_RATE_LIMIT")
        self.assertEqual(iw.classify({"type": "search_block", "source": "searxng_google"})["cause"], "EGRESS_BLOCK")
        self.assertEqual(iw.classify({"type": "captcha"})["cause"], "EGRESS_BLOCK")
        self.assertEqual(iw.classify({"type": "end", "status": "signalled", "signal": 15})["cause"], "HOST_INTERRUPT")
        self.assertEqual(iw.classify({"type": "end", "status": "error", "traceback_lines": ["ValueError: port"]})["cause"], "CODE_BUG")

    def test_block_reasons(self):
        g = iw.classify({"type": "search_block", "source": "searxng_google", "reason": "SearXNG upstream 'google': Suspended: access denied"})
        self.assertEqual(g["cause"], "EGRESS_BLOCK")
        self.assertIn("suspension echo", g["why"])
        b = iw.classify({"type": "search_block", "source": "searxng_brave", "reason": "SearXNG upstream 'brave': too many requests"})
        self.assertEqual(b["cause"], "EXTERNAL_RATE_LIMIT")

    def test_unverified_capped(self):
        c = iw.classify({"cause": "HOST_INTERRUPT", "confidence": 0.9, "verified": False})
        self.assertLessEqual(c["confidence"], 0.5)

    def test_no_invented_culprit(self):
        c = iw.classify({"type": "message_truncated", "detail": "message ended mid-sentence"})
        self.assertEqual(c["cause"], "UNKNOWN")
        self.assertIn(c["cause"], iw.CAUSES)

    def test_hang_vs_kill(self):
        self.assertEqual(iw.classify({"type": "silent_stop", "pid_alive": False})["cause"], "HOST_INTERRUPT")
        self.assertEqual(iw.classify({"type": "silent_stop", "pid_alive": True})["cause"], "UNKNOWN")


class WatchAndScan(unittest.TestCase):
    def test_heartbeats_and_end(self):
        with tempfile.TemporaryDirectory() as d:
            log = Path(d) / "w.jsonl"
            w = iw.Watch(log, "t", interval=0.1, state_fn=lambda: "step")
            w.start()
            time.sleep(0.35)
            w.end("ok")
            recs = iw.read_log(log)
            types = [r["type"] for r in recs]
            self.assertEqual(types[0], "start")
            self.assertEqual(types[-1], "end")
            self.assertGreaterEqual(types.count("heartbeat"), 2)
            self.assertEqual(iw.scan_silent_stops(recs), [])

    def test_silent_stop_detected(self):
        old = (dt.datetime.now(iw.TZ) - dt.timedelta(seconds=120)).strftime("%Y-%m-%dT%H:%M:%S%z")
        recs = [{"layer": "watch", "type": "start", "job": "j", "pid": 999999, "seq": 0, "ts": old, "interval_s": 5},
                {"layer": "watch", "type": "heartbeat", "job": "j", "pid": 999999, "seq": 1, "ts": old}]
        out = iw.scan_silent_stops(recs, pid_alive=lambda p: False)
        self.assertEqual(len(out), 1)
        self.assertEqual(iw.classify(out[0])["cause"], "HOST_INTERRUPT")

    def test_wrapped_signal(self):
        with tempfile.TemporaryDirectory() as d:
            log = Path(d) / "w.jsonl"
            rc = iw.run_wrapped(log, "ok", ["python3", "-c", "print('hi')"], interval=0.2)
            self.assertEqual(rc, 0)
            end = [r for r in iw.read_log(log) if r["type"] == "end"][0]
            self.assertEqual(end["status"], "ok")


class RankAndCorrelate(unittest.TestCase):
    def test_rank_damps_counts(self):
        evs = [{"ts": "2026-11-23T07:38:00-0500", "http_status": 429, "effect": "STALL"},
               {"ts": "2026-11-23T07:40:00-0500", "type": "search_block", "source": "g", "count": 1000, "effect": "DEGRADE"}]
        for e in evs:
            e["class"] = iw.classify(e)
        r = iw.rank(evs)
        self.assertEqual({x["cause"] for x in r}, {"EXTERNAL_RATE_LIMIT", "EGRESS_BLOCK"})
        corr = iw.correlate(evs)
        self.assertEqual(corr[0]["nearby_by_cause"], {"EGRESS_BLOCK": 1000})


if __name__ == "__main__":
    unittest.main()
