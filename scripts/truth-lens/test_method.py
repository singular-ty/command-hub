"""Tests for the S3v3n Method modules (evidence, graph, provenance, synonyms, pivots,
negative_space, disconfirm, searchlog, capture, loop). Offline; the patent fixture is the
real patents.google.com page for US10144532B2 fetched 2026-11-23.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""

import gzip
import json
import tempfile
import unittest
from pathlib import Path

import capture
import disconfirm
import evidence as ev
import negative_space
import pivots
import provenance
import synonyms
from graph import EdgeRejected, EntityGraph
from loop import Hunt, _assignee_type
from searchlog import SearchLog

HERE = Path(__file__).parent
PATENT_URL = "https://patents.google.com/patent/US10144532B2/en"
HTML = gzip.open(HERE / "fixtures/google_patents_US10144532B2_2026-11-23.html.gz", "rt").read()
REC = pivots.parse_google_patent(HTML, PATENT_URL)


class TestEvidence(unittest.TestCase):
    def test_states_and_absence(self):
        self.assertEqual(len(ev.STATES), 12)  # kernel §7's 11 + legacy UNVERIFIED (Method §17)
        self.assertEqual(len(ev.KERNEL_STATES), 11)
        self.assertIn("DISPROVEN", ev.STATES)
        f = ev.absence_finding("x should exist", "", ["q1"])
        self.assertEqual(f["status"], [ev.ABSENCE_OBSERVED, ev.SIGNIFICANCE_UNKNOWN])
        self.assertEqual(f["location_status"], "NOT_LOCATED_IN_CURRENT_SEARCH")
        self.assertNotEqual(f["location_status"], ev.DOES_NOT_EXIST)
        g = ev.absence_finding("x", "", ["q"], established_by="src:abc")
        self.assertEqual(g["location_status"], ev.DOES_NOT_EXIST)

    def test_no_backdating(self):
        c = ev.Claim(id="c1", text="t", state="UNVERIFIED")
        c.set_state("DOCUMENTED", "primary page states it", confidence=5, new_source_ids=["src:page"])  # promotion needs new evidence (kernel §7)
        with self.assertRaises(ev.BackdateError):
            c.set_state("DISPROVEN", "late", ts="2000-01-01T00:00:00+0000")
        self.assertEqual([h["to"] for h in c.history], ["UNVERIFIED", "DOCUMENTED"])
        with self.assertRaises(ValueError):
            c.set_state("DOCUMENTED", "x", confidence=6)

    def test_grade(self):
        self.assertEqual(ev.grade(), 0)
        self.assertEqual(ev.grade(weak_chains=3), 1)
        self.assertEqual(ev.grade(secondary_chains=1), 2)
        self.assertEqual(ev.grade(secondary_chains=1, weak_chains=1), 3)
        self.assertEqual(ev.grade(primary_chains=1, weak_chains=1), 4)
        self.assertEqual(ev.grade(primary_chains=1, primary_states_directly=True), 5)

    def test_raw_vs_analysis_layers(self):
        L = ev.Ledger()
        s = L.add_raw(ev.RawSource.make(PATENT_URL, REC["title"], HTML))
        with self.assertRaises(ValueError):
            L.add_claim(ev.Claim(id="c", text="t", state="DOCUMENTED", source_ids=["src:nope"]))
        L.add_claim(ev.Claim(id="c", text="inventor is Pais", state="DOCUMENTED", source_ids=[s.id]))
        d = L.to_dict()
        self.assertEqual(len(d["raw_layer"]), 1)
        self.assertEqual(d["analysis_layer"][0]["source_ids"], [s.id])


class TestPatentParse(unittest.TestCase):
    def test_fields(self):
        self.assertEqual(REC["publication_number"], "US10144532B2")
        self.assertEqual(REC["title"], "Craft using an inertial mass reduction device")
        self.assertEqual(REC["inventors"], ["Salvatore Cezar Pais"])
        self.assertIn("United States Department of the Navy", REC["assignee_original"])
        self.assertEqual(REC["filing_date"], "2016-04-28")
        self.assertEqual(REC["publication_date"], "2018-12-04")
        self.assertEqual(len(REC["cited_patents"]), 0)
        self.assertEqual({c["publication_number"] for c in REC["cited_by"]}, {"US10669973B2", "DE112022000319T5", "US12553420B2"})
        self.assertEqual([c["publication_number"] for c in REC["cited_by_family"]], ["US10135366B2"])
        self.assertEqual(len(REC["non_patent_citations"]), 6)
        self.assertIn("B64G1/409", REC["cpc"])
        self.assertTrue(any(e["code"] == "FP" for e in REC["legal_events"]))

    def test_plan_and_materials(self):
        kinds = {p["kind"] for p in pivots.plan(REC)}
        self.assertTrue({"inventor", "agency", "citation_fwd", "family", "classification", "npl_citation"} <= kinds)
        self.assertIn("niobium", [m["material"] for m in pivots.extract_materials(REC["_text"])])
        self.assertEqual(pivots.extract_patent_numbers("see US10144532B2 and US 2017/0313446"), ["US10144532B2"])


def _fixture(pub):
    url = f"https://patents.google.com/patent/{pub}/en"
    return pivots.parse_google_patent(gzip.open(HERE / f"fixtures/google_patents_{pub}_2026-11-23.html.gz", "rt").read(), url)


class TestRealPairs(unittest.TestCase):
    """Two more pages fetched live 2026-11-23 during the US10144532B2 hunt."""

    def test_de_placeholder_inventor_dropped(self):
        de = _fixture("DE112022000319T5")
        self.assertEqual(de["title"], "DRIVE SYSTEM, INERTIAL DAMPER AND FORCE FIELD GENERATOR")
        self.assertFalse(any("Anmelder" in i for i in de["inventors"]))

    def test_terminology_shift_real(self):
        us2 = _fixture("US10322827B2")
        self.assertEqual(us2["inventors"], ["Salvatore Cezar Pais"])
        for r in (REC, us2):
            r = r.setdefault("materials", [m["material"] for m in pivots.extract_materials(r["_text"])])
        x = synonyms.terminology_shift(REC, us2, disconfirm.same_org)
        self.assertEqual(x["status"], "CORRELATED TERMINOLOGY SHIFT")
        self.assertEqual((x["old"]["id"], x["new"]["id"]), ("US10144532B2", "US10322827B2"))
        de = _fixture("DE112022000319T5")
        de["materials"] = [m["material"] for m in pivots.extract_materials(de["_text"])]
        self.assertIsNone(synonyms.terminology_shift(REC, de, disconfirm.same_org))  # CPC/material only, no WHO anchor


class TestGraph(unittest.TestCase):
    def setUp(self):
        self.g = EntityGraph()
        self.g.add_source("src:p", PATENT_URL, REC["title"], provenance.PRIMARY, "patent")
        self.p = self.g.add_entity("PATENT", "US10144532B2", source_id="src:p")
        self.i = self.g.add_entity("PERSON", "Salvatore Cezar Pais", source_id="src:p")

    def test_edge_requirements(self):
        e = self.g.add_edge(self.i, self.p, "inventor_of", why="page lists inventor", source_id="src:p", date="2016-04-28", evidence_class="DOCUMENTED")
        self.assertEqual(e["evidence_class"], "DOCUMENTED")
        for kw in [dict(why=""), dict(why="it feels connected"), dict(source_id=""), dict(source_id="src:unknown"), dict(date=""), dict(evidence_class="VIBES")]:
            base = dict(why="page lists inventor", source_id="src:p", date="2016-04-28", evidence_class="DOCUMENTED")
            base.update(kw)
            with self.assertRaises(EdgeRejected):
                self.g.add_edge(self.i, self.p, "inventor_of", **base)
        self.assertEqual(len(self.g.rejected), 6)
        self.assertIsNone(self.g.try_edge(self.i, self.p, "x", why="", source_id="src:p", date="d", evidence_class="DOCUMENTED"))

    def test_entity_types_branches_unknown_card(self):
        self.assertEqual(len(__import__("graph").ENTITY_TYPES), 12)
        with self.assertRaises(ValueError):
            self.g.add_entity("RUMOR", "x")
        u = self.g.add_unknown(self.p, "who funded this?")
        self.assertEqual(self.g.nodes[u]["name"], "UNKNOWN NODE")
        self.g.add_edge(self.i, self.p, "inventor_of", why="page lists inventor", source_id="src:p", date="2016-04-28", evidence_class="DOCUMENTED")
        b = self.g.branches()
        self.assertIn(self.p, b["PATENT"])
        self.assertIn(self.i, b["PEOPLE"])
        self.assertEqual(len(self.g.cross_branch_edges()), 1)
        card = self.g.card(self.p)
        self.assertEqual(card["PEOPLE"], ["Salvatore Cezar Pais"])
        self.assertEqual(card["SOURCES"], [PATENT_URL])

    def test_timeline_contradiction_growth_roundtrip(self):
        before = self.g.snapshot_keys()
        self.g.add_entity("PATENT", "US20170313446A1", dates={"published": "2017-11-02"})
        self.assertTrue(EntityGraph.growth(before, self.g.snapshot_keys())["deeper"])
        self.assertFalse(EntityGraph.growth(self.g.snapshot_keys(), self.g.snapshot_keys())["deeper"])
        self.assertEqual(self.g.timeline()[0]["date"], "2017-11-02")
        # Re-capturing the same page (new source id, same URL) and re-stating an edge is NOT deeper.
        snap = self.g.snapshot_keys()
        self.g.add_source("src:p2", PATENT_URL, REC["title"], provenance.PRIMARY, "patent")
        self.g.add_edge(self.i, self.p, "inventor_of", why="page lists inventor", source_id="src:p", date="2016-04-28", evidence_class="DOCUMENTED")
        snap2 = self.g.snapshot_keys()
        self.g.add_edge(self.i, self.p, "inventor_of", why="page lists inventor", source_id="src:p2", date="2016-04-28", evidence_class="DOCUMENTED")
        self.assertFalse(EntityGraph.growth(snap2, self.g.snapshot_keys())["deeper"])
        self.assertEqual(snap["sources"], snap2["sources"])
        c = self.g.add_contradiction({"claim": "a"}, {"claim": "b"}, "t")
        self.assertIn("Different definitions?", c["questions"])
        g2 = EntityGraph.from_dict(json.loads(json.dumps(self.g.to_dict())))
        self.assertEqual(g2.stats(), self.g.stats())


class TestProvenance(unittest.TestCase):
    def test_quality(self):
        self.assertEqual(provenance.quality(PATENT_URL), provenance.PRIMARY)
        self.assertEqual(provenance.quality("https://web.archive.org/web/20240215000000/https://patents.google.com/patent/US10144532B2/en"), provenance.PRIMARY)
        self.assertEqual(provenance.quality("https://www.thewarzone.com/x"), provenance.STRONG_SECONDARY)
        self.assertEqual(provenance.quality("https://www.reddit.com/r/UFOs/x"), provenance.WEAKER)
        self.assertEqual(provenance.quality("https://www.navy.mil/x"), provenance.PRIMARY)

    def test_copy_chain_collapse(self):
        text = REC["abstract"]
        srcs = [
            {"id": "a", "url": "https://blog.example/a", "text": text, "cites": [PATENT_URL]},
            {"id": "b", "url": "https://news.example/b", "text": "unrelated words " * 30, "cites": [PATENT_URL]},
            {"id": "c", "url": "https://forum.example/c", "text": text},
            {"id": "d", "url": "https://other.example/d", "text": "something else entirely " * 20},
        ]
        ic = provenance.independent_counts(srcs)
        self.assertEqual(ic["links"], 4)
        self.assertEqual(ic["independent_chains"], 2)


class TestSynonyms(unittest.TestCase):
    def test_terminology_shift(self):
        a = dict(REC, materials=["niobium"])
        b = {"publication_number": "X", "title": "Electromagnetic field generator", "inventors": ["Salvatore Cezar Pais"],
             "assignee_original": ["The United States Of America As Represented By The Secretary Of The Navy"], "cpc": ["B64G1/409"], "priority_date": "2017-01-01"}
        x = synonyms.terminology_shift(a, b, disconfirm.same_org)
        self.assertEqual(x["status"], "CORRELATED TERMINOLOGY SHIFT")
        self.assertEqual(x["old"]["id"], "US10144532B2")
        self.assertIsNone(synonyms.terminology_shift(a, dict(b, inventors=[], cpc=[]), disconfirm.same_org))

    def test_clusters_and_mutation(self):
        self.assertIn("gravity_propulsion", synonyms.clusters_for("inertial mass reduction craft"))
        self.assertEqual(synonyms.CLUSTERS["niobium"]["origin"], "USER (§06 verbatim)")
        v = synonyms.mutate('site:patents.google.com intext:"inertial mass reduction"', 50)
        qs = [x["query"] for x in v]
        self.assertIn('site:patents.google.com intext:"field propulsion"', qs)
        self.assertTrue(all(q.startswith("site:patents.google.com intext:") for q in qs))
        self.assertIn("NIOBIUM", synonyms.case_variants("niobium"))


class TestNegativeSpace(unittest.TestCase):
    def test_patent_expectations_on_real_record(self):
        out = negative_space.split(negative_space.patent_expectations(REC, {"wayback": {"closest": {"timestamp": "20240520"}}}))
        exp = [f["expected"] for f in out["NEGATIVE_SPACE_FINDINGS"]]
        self.assertTrue(any("foreign equivalents" in e for e in exp))
        self.assertTrue(any("cite earlier patents" in e for e in exp))
        self.assertTrue(all(f["location_status"] == "NOT_LOCATED_IN_CURRENT_SEARCH" for f in out["NEGATIVE_SPACE_FINDINGS"]))
        present = [f["expected"] for f in out["PRESENT_AS_EXPECTED"]]
        self.assertTrue(any("archived copy" in e for e in present))
        self.assertTrue(any("Later work cites" in e for e in present))
        gaps = [f for f in out["NEGATIVE_SPACE_FINDINGS"] if "§44" in f["expected"]]
        self.assertTrue(gaps and "2018-12-04" in gaps[0]["observed"])

    def test_untested_expectations_not_asserted(self):
        out = negative_space.patent_expectations(REC, {})
        self.assertFalse(any("Inventor" in f["expected"] or "funding" in f["expected"].lower() or "archived" in f["expected"] for f in out))


class TestDisconfirm(unittest.TestCase):
    def test_queries_and_scoring(self):
        qs = disconfirm.queries("US10144532B2", {"patent": "US10144532B2", "title": REC["title"], "inventors": REC["inventors"], "assignees": REC["assignee_original"]})
        tests = {q["tests"] for q in qs}
        self.assertTrue({"debunk", "correction", "retraction", "same-name person", "expired patent / abandoned application"} <= tests)
        sc = disconfirm.score_hits([{"title": "Navy UFO patents are a hoax?", "url": "u1"}, {"title": "Craft using an inertial mass reduction device", "url": "u2"}])
        self.assertEqual(sc["n_disconfirming_language"], 1)

    def test_org_variants(self):
        # Real assignee strings seen on patents.google.com pages for this inventor (incl. the 'Nary' typo).
        names = ["US Department of Navy", "United States, Nary, Secretary of", "DEPARTMENT OF THE NAVY, MARYLAND",
                 "The United States Of America As Represented By The Secretary Of The Navy", "Individual"]
        self.assertEqual(len(disconfirm.org_groups(names)), 2)
        self.assertFalse(disconfirm.same_org("Department of the Navy", "Department of the Army"))
        s = disconfirm.same_name_check("Salvatore Cezar Pais", [{"affiliation": n} for n in names[:4]])
        self.assertTrue(s["verdict"].startswith("CONSISTENT"))

    def test_coincidence_and_same_name(self):
        r = disconfirm.overlap_rarity({"cpc:B64G1/409"}, {"cpc:B64G1/409", "x"}, [{"cpc:B64G1/409"}, {"a"}, {"b"}, {"c"}, {"d"}])
        self.assertEqual(r["baseline_sharing"], 1)
        self.assertEqual(r["verdict"], "COMMON — coincidence plausible")
        self.assertEqual(disconfirm.overlap_rarity({"x"}, {"x"}, [])["verdict"], "NO BASELINE")
        with self.assertRaises(ValueError):
            disconfirm.overlap_rarity({"y"}, {"x"}, [])
        s = disconfirm.same_name_check("Salvatore Cezar Pais", [{"affiliation": "US Navy"}, {"affiliation": "us navy"}])
        self.assertTrue(s["verdict"].startswith("CONSISTENT"))
        s2 = disconfirm.same_name_check("J Smith", [{"affiliation": "A"}, {"affiliation": "B"}])
        self.assertTrue(s2["verdict"].startswith("POSSIBLE SAME-NAME"))


class TestSearchLogCapture(unittest.TestCase):
    def test_append_only_and_dead_memory(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "log.jsonl"
            L = SearchLog(p)
            a = L.log("Q one", "e", "ok", 0, [])
            self.assertTrue(a["dead_end"])
            self.assertFalse(a["repeat_dead_end"])
            self.assertTrue(L.is_dead("q  ONE", "e"))
            b = L.log("q one", "e", "ok", 0, [])
            self.assertTrue(b["repeat_dead_end"])
            L.log("blocked q", "e", "blocked", 0, [])
            self.assertFalse(L.is_dead("blocked q", "e"))
            self.assertEqual(len(SearchLog(p).entries()), 3)
            self.assertEqual(len(p.read_text().splitlines()), 3)

    def test_capture(self):
        with tempfile.TemporaryDirectory() as d:
            c = capture.capture(PATENT_URL, HTML, Path(d), title=REC["title"], wayback={"closest": {"url": "https://web.archive.org/web/2024/x", "timestamp": "2024"}})
            self.assertEqual(len(c["sha256"]), 64)
            self.assertTrue(Path(c["saved_as"]).exists())
            self.assertEqual(c["archive_link"], "https://web.archive.org/web/2024/x")


class TestLoopOffline(unittest.TestCase):
    """Runs the §32 loop with the real fixture and with search unavailable (no network)."""

    def run_hunt(self, d):
        def pf(pub):
            if pub == "US10144532B2":
                return {"status": "ok", "via": "fixture", "url": PATENT_URL, "html": HTML, "record": pivots.parse_google_patent(HTML, PATENT_URL)}
            return {"status": "error", "reason": "offline test"}
        h = Hunt("US10144532B2 inertial mass reduction craft", Path(d), search_fn=lambda q, s: {"results": [], "rejected": [], "sources": []},
                 patent_fn=pf, verbose=False)
        return h, h.run(2, full_scan=True, absence=True, deeper=True)

    def test_loop(self):
        with tempfile.TemporaryDirectory() as d:
            h, r = self.run_hunt(d)
            self.assertTrue(r["iterations"][0]["deeper"])
            self.assertFalse(r["iterations"][1]["deeper"])  # nothing new offline → NOT DEEPER
            for f in ("report.md", "graph.json", "negative_space.json", "searchlog.jsonl"):
                self.assertTrue((Path(d) / f).exists(), f)
            rep = (Path(d) / "report.md").read_text()
            for sec in ("TARGET:", "OBSERVED:", "DOCUMENTED:", "CORRELATED:", "INFERRED:", "MISSING:", "CONTRADICTIONS:", "HYPOTHESES:", "DISCONFIRMATION:", "NEXT PIVOTS:", "## Uncertainty (§36)", "NOT DEEPER"):
                self.assertIn(sec, rep)
            self.assertEqual(h.g.rejected, [])
            self.assertEqual(len(h.g.contradictions), 1)  # expires 2036 vs lapsed 2022
            self.assertTrue(all(e["why"] and e["source"] and e["date"] for e in h.g.edges))
            # Untested branches stay untested
            self.assertTrue(any(x["id"] == "H1" and x["state"] == "HYPOTHESIS" for x in h.hypotheses))
            self.assertEqual(json.loads((Path(d) / "negative_space.json").read_text())["mode"], "absence (§24)")

    def test_assignee_type(self):
        self.assertEqual(_assignee_type("Andrew Currie"), "PERSON")
        self.assertEqual(_assignee_type("Lockheed Martin Corp"), "COMPANY")
        self.assertEqual(_assignee_type("United States Department of the Navy"), "AGENCY")


if __name__ == "__main__":
    unittest.main()
