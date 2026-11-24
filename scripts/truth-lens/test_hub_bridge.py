"""hub_bridge: the Command Hub's JSON bridge returns the Python rules unchanged (no TS re-implementation)."""

import json
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import hub_bridge  # noqa: E402


class TestHubBridge(unittest.TestCase):
    def test_taxonomy_has_kernel_11(self):
        t = hub_bridge.taxonomy({})
        self.assertEqual(len(t["kernel_states"]), 11)
        self.assertIn("SOURCE_BACKED", t["evidential"])
        self.assertEqual(set(t["source_tiers"]), {"1", "2", "3", "4", "5"})

    def test_grade_blocks_silent_promotion(self):
        self.assertFalse(hub_bridge.grade({"old": "CORRELATED", "new": "DOCUMENTED"})["allowed"])
        self.assertFalse(hub_bridge.grade({"old": "DISPROVEN", "new": "OBSERVED"})["allowed"])
        ok = hub_bridge.grade({"old": "HYPOTHESIS", "new": "SOURCE-BACKED", "new_source": True, "confidence": 0.8})
        self.assertTrue(ok["allowed"])
        self.assertEqual(ok["confidence"]["unit"], 0.8)
        self.assertTrue(hub_bridge.grade({"old": "DOCUMENTED", "new": "CORRELATED"})["allowed"])  # demotion is free

    def test_grade_rejects_fact(self):
        with self.assertRaises(ValueError):
            hub_bridge.grade({"new": "FACT"})

    def test_tier(self):
        self.assertEqual(hub_bridge.tier({"url": "https://patents.google.com/patent/US10144532B2/en"})["tier"], 1)
        with self.assertRaises(ValueError):
            hub_bridge.tier({"url": "https://x.example", "override": 1})

    def test_recall_never_invents(self):
        with tempfile.TemporaryDirectory() as d:
            r = hub_bridge.recall({"query": "anything", "memory": os.path.join(d, "m.jsonl")})
            self.assertEqual(r["result"], "NO VERIFIED MEMORY FOUND")
            self.assertTrue(r["chain"]["ok"])

    def test_engagement_off_by_default(self):
        old = os.environ.pop("TRUTH_LENS_ENGAGEMENT_SPOOF", None)
        try:
            e = hub_bridge.engagement({"check": True, "scope": None, "target": "example.com"})
            if e["present"]:
                self.assertFalse(e["stage1_enabled"])
                self.assertFalse(e["gate"]["allowed"])
                self.assertEqual(e["gate"]["stage"], 1)
                self.assertNotIn("headers", e)
        finally:
            if old is not None:
                os.environ["TRUTH_LENS_ENGAGEMENT_SPOOF"] = old

    def test_cli_json_envelope(self):
        out = subprocess.run([sys.executable, os.path.join(HERE, "hub_bridge.py"), "grade", json.dumps({"old": "INFERRED", "new": "OBSERVED"})],
                             capture_output=True, text=True, check=True).stdout
        j = json.loads(out)
        self.assertTrue(j["ok"])
        self.assertFalse(j["result"]["allowed"])
        bad = subprocess.run([sys.executable, os.path.join(HERE, "hub_bridge.py"), "nope"], capture_output=True, text=True)
        self.assertEqual(bad.returncode, 2)


if __name__ == "__main__":
    unittest.main()
