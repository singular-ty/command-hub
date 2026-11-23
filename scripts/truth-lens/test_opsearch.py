"""Offline tests for operator_parser, verifier, canary classification and RRF.

Fixtures in fixtures/ are excerpts of real captures (see each file's note);
constructed lists are used only where the test is about the arithmetic.
"""

from __future__ import annotations

import json
import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from operator_parser import parse, plain_core  # noqa: E402
from verifier import FAIL, PASS, UNKNOWN, check_result, hard_filter, score  # noqa: E402

FIX = Path(__file__).with_name("fixtures")


def _google_manual():
    from manual_ingest import parse_json_payload

    rows = parse_json_payload(json.loads((FIX / "google_manual_2026-11-22.json").read_text()), "google")
    by_q: dict[str, list] = {}
    for r in rows:
        if r.get("is_ad"):
            continue
        r = dict(r, url_precision=(r.get("extra") or {}).get("url_precision"))
        by_q.setdefault(r["query"], []).append(r)
    return by_q


def _bing():
    d = json.loads((FIX / "bing_tumbleweed_rerun_2026-11-22.json").read_text())
    return {c["query"]: c["results"] for c in d["captures"]}


class ParserTests(unittest.TestCase):
    def test_tumbleweed_q04(self):
        p = parse('site:patents.google.com inurl:"patent" intext:"niobium" AND intext:"superalloy"')
        self.assertEqual(p.core, "niobium superalloy")
        self.assertEqual(p.to_dict()["operator_keys"], ["site:patents.google.com", "inurl:patent", "intext:niobium", "intext:superalloy"])
        self.assertTrue(any("AND" in w for w in p.warnings))

    def test_or_group(self):
        p = parse('intext:"gravitational mass reduction" OR intext:"repulsive gravity" intext:craft')
        groups = p.operator_groups()
        self.assertEqual(len(groups), 2)
        self.assertEqual(len(groups[0]), 2)

    def test_lowercase_or_is_a_word(self):
        p = parse('intext:"NASA" or intext:"CERN"')
        self.assertEqual(len(p.operator_groups()), 2)
        self.assertIn("or", p.core.split())

    def test_negations_and_dates(self):
        p = parse('"Ahnenerbe" Crete -site:reddit.com -pinterest before:2010-05 after:2001')
        keys = p.to_dict()["operator_keys"]
        self.assertIn("-site:reddit.com", keys)
        self.assertIn("-term:pinterest", keys)
        self.assertEqual(p.single("before"), ["2010-05"])
        self.assertEqual(p.single("after"), ["2001"])
        self.assertEqual(plain_core(p), "Ahnenerbe Crete")

    def test_ext_alias_allintext_around_cache_related(self):
        self.assertEqual(parse("report ext:PDF").single("filetype"), ["pdf"])
        p = parse("allintext: niobium superalloy turbine")
        self.assertEqual(p.values("intext"), ["niobium", "superalloy", "turbine"])
        a = parse("tesla AROUND(3) patent").operator_groups()[0][0]
        self.assertEqual((a.op, a.extra["n"]), ("around", 3))
        self.assertEqual(parse("cache:example.com/page").cache, "example.com/page")
        self.assertEqual(parse("related:nasa.gov").single("related"), ["nasa.gov"])

    def test_broken_bare_site_word(self):
        p = parse('inurl:"patent" intext:"craft" AND intext:"gravity" site')  # TW-Q10 as captured
        self.assertTrue(any("broken operator" in w for w in p.warnings))


class VerifierTests(unittest.TestCase):
    def test_site_and_inurl_on_real_bing_capture(self):
        q = 'site:patents.google.com inurl:"patent" intext:"niobium" AND intext:"superalloy"'
        sc = score(q, _bing()[q])
        self.assertEqual(sc["n_results"], 10)
        self.assertEqual(sc["operators"]["site:patents.google.com"]["compliance"], 0.0)
        # Snippets cannot prove absence of body text: intext stays unverifiable.
        self.assertIsNone(sc["operators"]["intext:niobium"]["compliance"])
        self.assertEqual(sc["operators"]["intext:niobium"]["unknown"], 10)

    def test_site_edu_ignored_on_real_google_capture(self):
        g = _google_manual()
        sc = score('"Project Serpo" site:.edu', g['"Project Serpo" site:.edu'])
        self.assertEqual(sc["operators"]["site:.edu"]["compliance"], 0.0)
        self.assertEqual(sc["operators"]["site:.edu"]["verifiable_fraction"], 1.0)

    def test_minus_site_mostly_honored_on_real_google_capture(self):
        g = _google_manual()
        q = '"Ahnenerbe" Crete -site:reddit.com -site:pinterest.com'
        sc = score(q, g[q])
        self.assertEqual(sc["operators"]["-site:pinterest.com"]["compliance"], 1.0)
        self.assertLess(sc["operators"]["-site:reddit.com"]["compliance"], 1.0)  # one reddit.com row leaked

    def test_domain_only_rows_cannot_judge_filetype(self):
        g = _google_manual()
        sc = score('"Project Serpo" filetype:pdf', g['"Project Serpo" filetype:pdf'])
        self.assertIsNone(sc["operators"]["filetype:pdf"]["compliance"])

    def test_body_text_decides_intext(self):
        p = parse("site:patents.google.com intext:niobium")
        r = {"url": "https://patents.google.com/patent/US10144532B2/en", "title": "Craft using an inertial mass reduction device", "snippet": ""}
        self.assertEqual(check_result(p, r)["intext:niobium"], UNKNOWN)
        self.assertEqual(check_result(p, r, body="... a niobium alloy shell ...")["intext:niobium"], PASS)
        self.assertEqual(check_result(p, r, body="no such metal here")["intext:niobium"], FAIL)

    def test_intext_does_not_match_url(self):
        p = parse("intext:niobium")
        r = {"url": "https://patents.google.com/?q=(niobium)", "title": "Google Patents", "snippet": ""}
        self.assertEqual(check_result(p, r)["intext:niobium"], UNKNOWN)

    def test_dates_and_snapshot_proof(self):
        p = parse("Project Serpo before:2010")
        self.assertEqual(check_result(p, {"url": "https://a.org/x", "date": "2006-01-02"})["before:2010"], PASS)
        self.assertEqual(check_result(p, {"url": "https://a.org/x", "date": "2012"})["before:2010"], FAIL)
        self.assertEqual(check_result(p, {"url": "https://a.org/x"})["before:2010"], UNKNOWN)
        self.assertEqual(check_result(p, {"url": "https://a.org/x", "extra": {"existed_by": "20060315"}})["before:2010"], PASS)
        pa = parse("x after:2010")
        self.assertEqual(check_result(pa, {"url": "https://a.org/x", "extra": {"existed_by": "20060315"}})["after:2010"], UNKNOWN)

    def test_or_and_filetype_and_hard_filter(self):
        p = parse("site:nasa.gov OR site:.edu filetype:pdf")
        rows = [
            {"url": "https://ntrs.nasa.gov/a.pdf", "title": "t"},
            {"url": "https://mit.edu/b.pdf", "title": "t"},
            {"url": "https://mit.edu/b.html", "title": "t"},
            {"url": "https://reddit.com/c.pdf", "title": "t"},
        ]
        kept, rej = hard_filter(p, rows)
        self.assertEqual([r["url"] for r in kept], ["https://ntrs.nasa.gov/a.pdf", "https://mit.edu/b.pdf"])
        self.assertEqual(len(rej), 2)

    def test_intitle_truncated_is_unknown(self):
        p = parse("intitle:Newgrange")
        self.assertEqual(check_result(p, {"url": "https://x.org/", "title": "Acoustic study of the passage tomb …"})["intitle:newgrange"], UNKNOWN)
        self.assertEqual(check_result(p, {"url": "https://x.org/", "title": "Acoustic study of a tomb"})["intitle:newgrange"], FAIL)

    def test_around(self):
        p = parse("tesla AROUND(2) patent")
        r = {"url": "https://x.org/", "title": "", "snippet": ""}
        self.assertEqual(check_result(p, r, body="the tesla coil patent of 1891")["AROUND(2):tesla~patent"], PASS)
        self.assertEqual(check_result(p, r, body="tesla was born in 1856 and much later filed a patent")["AROUND(2):tesla~patent"], FAIL)


class CanaryTests(unittest.TestCase):
    def test_google_site_edu_classified_ignored(self):
        import canary

        g = _google_manual()
        can = {"id": "t", "q": '"Project Serpo" site:.edu'}
        ev = canary.make_event(can, "google_manual", {"status": "ok", "results": g[can["q"]]}, {"status": "ok", "results": g["Project Serpo"]}, {}, "test", "2026-11-22T19:05:00-0500", "t")
        self.assertEqual(ev["class"], "IGNORED")
        self.assertGreaterEqual(ev["overlap_vs_twin"]["jaccard"], 0.5)

    def test_blocked_and_empty(self):
        import canary

        can = {"id": "t", "q": "site:nasa.gov x"}
        self.assertEqual(canary.make_event(can, "e", {"status": "blocked", "reason": "access denied", "results": []}, None, {}, "s", "t", "r")["class"], "BLOCKED")
        self.assertEqual(canary.make_event(can, "e", {"status": "ok", "results": []}, None, {}, "s", "t", "r")["class"], "EMPTY")

    def test_worst_operator_drives_class(self):
        import canary

        # Real pattern from the live run: phrase obeyed, site: ignored, list == twin.
        self.assertEqual(canary.classify_fields("ok", 200, "", 10, {"phrase:niobium": 1.0, "site:sec.gov": 0.0}, {"similar_to_twin": True}), "IGNORED")
        self.assertEqual(canary.classify_fields("ok", 200, "", 10, {"site:sec.gov": 0.7}, None), "PARTIAL")
        self.assertEqual(canary.classify_fields("ok", 200, "", 10, {"site:sec.gov": None}, None), "UNVERIFIABLE")

    def test_bing_tumbleweed_degraded_without_twin(self):
        import canary

        q = 'site:patents.google.com inurl:"patent" intext:"niobium" AND intext:"superalloy"'
        ev = canary.make_event({"id": "tw", "q": q}, "searxng_bing", {"status": "ok", "results": _bing()[q]}, None, {}, "s", "t", "r")
        self.assertEqual(ev["class"], "DEGRADED")

    def test_change_point(self):
        import canary

        base = {"engine": "e", "egress": {"route": "direct"}, "canary_id": "c", "op_status": "ok", "op_n": 10}
        evs = [
            dict(base, ts="2026-11-22T10:00:00-0500", compliance={"site:nasa.gov": 1.0}, overlap_vs_twin={"similar_to_twin": False}),
            dict(base, ts="2026-11-22T11:00:00-0500", compliance={"site:nasa.gov": 0.0}, overlap_vs_twin={"similar_to_twin": True}),
        ]
        cps = canary.change_points(evs)
        self.assertEqual(len(cps), 1)
        self.assertEqual((cps[0]["from"], cps[0]["to"]), ("HONORED", "IGNORED"))


class RrfTests(unittest.TestCase):
    def test_rrf_fuses_and_rewards_agreement(self):
        from opsearch import rrf

        s = rrf({"a": ["x", "y", "z"], "b": ["y", "w"]}, k=60)
        self.assertAlmostEqual(s["y"], 1 / 62 + 1 / 61)
        self.assertAlmostEqual(s["x"], 1 / 61)
        self.assertGreater(s["y"], s["x"])
        self.assertEqual(max(s, key=s.get), "y")

    def test_rrf_ignores_duplicate_within_list(self):
        from opsearch import rrf

        s = rrf({"a": ["x", "x", "y"]}, k=60)
        self.assertAlmostEqual(s["x"], 1 / 61)
        self.assertAlmostEqual(s["y"], 1 / 63)


if __name__ == "__main__":
    unittest.main()
