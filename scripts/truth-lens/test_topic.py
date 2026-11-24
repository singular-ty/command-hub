"""Offline tests for topic mode (hunt.py --claims). No network."""
import json, tempfile, unittest
from pathlib import Path
import topic

PAGES = {
    "https://a.example.org/x": "The secondary rainbow has its colours reversed because of two internal reflections in each drop. " * 5,
    "https://en.wikipedia.org/wiki/Rainbow": "In a secondary rainbow the order is reversed; light undergoes two internal reflections. " * 5,
    "https://c.example.net/y": "Some say the secondary rainbow is not reversed at all. " * 5,
}

def search(q):
    return {"sources": [{"source": "fake", "status": "ok"}], "results": [{"url": "http:///go/v1/stub", "title": "stub"}] + [{"url": u, "title": u, "rank": i + 1} for i, u in enumerate(PAGES)]}

def fetch(u):
    t = PAGES.get(u)
    return {"status": "ok", "via": "test", "text": t, "sha256": "0" * 64, "bytes": len(t)} if t else {"status": "unavailable", "why": "no page"}

SPEC = {"target": "rainbow", "claims": [
    {"id": "C1", "text": "secondary reversed", "dossier_tag": "DOCUMENTED", "dossier_section": "3.3", "support": [r"secondary", r"revers", r"two internal reflections"],
     "queries": ["secondary rainbow"], "dossier_urls": [], "contra": [r"not reversed"]},
    {"id": "C2", "text": "unicorns", "dossier_tag": "NEW", "dossier_section": "-", "support": [r"unicorn"], "queries": ["unicorn"], "dossier_urls": [], "contra": []}],
    "expectations": [{"id": "E1", "if_true": "x", "expected": "y", "pattern": [r"zebra"], "queries": [], "dossier_urls": []}]}

class TopicTest(unittest.TestCase):
    def run_hunt(self):
        d = tempfile.mkdtemp()
        h = topic.TopicHunt(json.loads(json.dumps(SPEC)), Path(d), search_fn=search, fetch_fn=fetch, fetch_top=3, say=lambda m: None)
        h.run()
        return h, Path(d)

    def test_and_semantics(self):
        self.assertEqual(topic.find_all([r"a", r"zzz"], "abc"), [])
        self.assertEqual(len(topic.find_all([r"a", r"b"], "abc")), 2)

    def test_grades_and_contradiction(self):
        h, _ = self.run_hunt()
        c1, c2 = h.claims
        self.assertEqual(c1["state"], "DOCUMENTED")          # 2 chains incl. wikipedia (strong)
        self.assertTrue(c1["grade"]["contested"])            # contra page kept, not dropped
        self.assertEqual(c2["state"], "NOT_LOCATED_IN_CURRENT_SEARCH")  # never DOES_NOT_EXIST
        self.assertEqual(h.expect[0]["state"], "ABSENCE_OBSERVED")
        self.assertTrue(any("no host" in (b.get("why") or "") for b in h.blocks))  # stub URL logged, not fetched

    def test_outputs(self):
        _, d = self.run_hunt()
        rep = (d / "report.md").read_text()
        for k in ("TARGET:", "OBSERVED:", "DOCUMENTED:", "MISSING:", "CONTRADICTIONS:", "DISCONFIRMATION:", "NEXT PIVOTS:"):
            self.assertIn(k, rep)
        self.assertTrue((d / "graph.json").exists() and (d / "searchlog.jsonl").exists())

    def test_disproven_needs_strong_contra(self):
        g = topic.grade([], [{"id": "a", "url": "https://blog.example/a", "text": "x"}, {"id": "b", "url": "https://other.example/b", "text": "y"}])
        self.assertEqual(g["state"], "NOT_LOCATED_IN_CURRENT_SEARCH")
        g = topic.grade([], [{"id": "a", "url": "https://blog.example/a", "text": "x"}, {"id": "b", "url": "https://en.wikipedia.org/wiki/B", "text": "y"}])
        self.assertEqual(g["state"], "DISPROVEN")

class MalformedUrlTest(unittest.TestCase):
    def test_bad_port_is_dropped_not_raised(self):
        from metrics import canonicalize_url
        self.assertEqual(canonicalize_url("https://example.org:s8ce6-0zk55/x"), "")


class WrapSafeTest(unittest.TestCase):
    def test_phase_wrap_has_no_jump(self):
        import numpy as np
        import anchors
        # cos/sin encoding is continuous across +/-pi; raw angles are not.
        a, b = np.pi - 1e-3, -np.pi + 1e-3
        self.assertLess(abs(np.cos(a) - np.cos(b)) + abs(np.sin(a) - np.sin(b)), 0.01)
        v = anchors.wrap_safe_unit("the same text")
        self.assertAlmostEqual(float(np.linalg.norm(v)), 1.0, places=6)
        self.assertEqual(v, anchors.wrap_safe_unit("the same text"))


if __name__ == "__main__":
    unittest.main()
