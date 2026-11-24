"""AXIOS kernel integration tests (docs/truth-lens/AXIOS_KERNEL.md §7, §12–§17, §21, §23–§29, §31, §37–§39).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Offline. Patent data is the real Google Patents capture fixture (2026-11-23). Memory tests use the
kernel's own illustrative examples (§24 Company A/B/C, §25 niobium-titanium) as test strings — they
are spec examples, not research findings.
"""

import contextlib
import gzip
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import axios  # noqa: E402
import evidence as ev  # noqa: E402
import hunt  # noqa: E402
import pivots  # noqa: E402
import provenance  # noqa: E402
import schemas  # noqa: E402
from graph import EdgeRejected, EntityGraph  # noqa: E402
from loop import Hunt  # noqa: E402
from memory import NO_MEMORY, MemoryError_, MemoryStore  # noqa: E402

HTML = gzip.open(HERE / "fixtures/google_patents_US10144532B2_2026-11-23.html.gz", "rt").read()
URL = "https://patents.google.com/patent/US10144532B2/en"
REC = pivots.parse_google_patent(HTML, URL)


class TestKernelTaxonomy(unittest.TestCase):
    def test_eleven_states_and_spellings(self):
        self.assertEqual(len(ev.KERNEL_STATES), 11)
        for k in ev.KERNEL_STATES:
            self.assertIn(ev.normalize_state(k), ev.STATES)
        self.assertEqual(ev.normalize_state("SOURCE-BACKED"), "SOURCE_BACKED")
        self.assertEqual(ev.normalize_state("unverified mechanism"), "UNVERIFIED_MECHANISM")
        self.assertEqual(ev.normalize_state("UNVERIFIED"), "UNVERIFIED")  # legacy still loads
        self.assertEqual(ev.display_state("UNVERIFIED_MECHANISM"), "UNVERIFIED MECHANISM")
        with self.assertRaises(ValueError):
            ev.normalize_state("FACT")

    def test_no_silent_promotion(self):
        for frm, to in (("CORRELATED", "DOCUMENTED"), ("INFERRED", "OBSERVED"), ("HYPOTHESIS", "SOURCE-BACKED"),
                        ("UNVERIFIED MECHANISM", "TESTED"), ("DISPROVEN", "DOCUMENTED")):
            c = ev.Claim(id="c", text="t", state=frm)
            with self.assertRaises(ev.SilentPromotion, msg=f"{frm}->{to}"):
                c.set_state(to, "looks right")
            with self.assertRaises(ev.SilentPromotion):  # re-citing an existing source is not new evidence
                c2 = ev.Claim(id="c2", text="t", state=frm, source_ids=["src:a"])
                c2.set_state(to, "same source again", new_source_ids=["src:a"])
            c.set_state(to, "primary page states it", new_source_ids=["src:new"])
            self.assertTrue(c.history[-1]["promotion"])
            self.assertEqual(c.history[-1]["new_sources"], ["src:new"])
        with self.assertRaises(ValueError):
            ev.Claim(id="c", text="t", state="HYPOTHESIS").set_state("FACT", "x", new_source_ids=["src:z"])
        d = ev.Claim(id="d", text="t", state="DOCUMENTED", source_ids=["src:a"])
        d.set_state("CORRELATED", "source re-read: it only aligns")  # demotion needs no new source
        with self.assertRaises(ev.SilentPromotion):
            ev.Claim(id="e", text="t", state="OBSERVED")  # evidential with no source = orphan claim

    def test_project_vs_mechanism_states_usable_on_edges(self):
        g = EntityGraph()
        g.add_source("src:x", URL)
        a = g.add_entity("TECHNOLOGY", "Project P", state="IMPLEMENTED")
        b = g.add_entity("CONCEPT", "Mechanism M", state="UNVERIFIED_MECHANISM")
        e = g.add_edge(a, b, "claims_mechanism", why="project README states it uses M", source_id="src:x", date="2026-11-23", evidence_class="UNVERIFIED_MECHANISM")
        self.assertEqual(e["evidence_class"], "UNVERIFIED_MECHANISM")

    def test_confidence_unit_mapping(self):
        self.assertEqual([ev.to_unit(i) for i in range(6)], [0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
        for i in range(6):
            self.assertEqual(ev.from_unit(ev.to_unit(i)), i)
        self.assertEqual(ev.from_unit(0.79), 4)
        self.assertEqual(ev.unit_label(1.0), "direct primary-source confirmation")
        for bad in (-0.1, 1.2, "0.5", True):
            with self.assertRaises(ValueError):
                ev.from_unit(bad)


class TestTiers(unittest.TestCase):
    def test_auto_tiers(self):
        cases = {("https://patents.google.com/patent/US10144532B2/en", ""): 1, ("https://www.sec.gov/x", ""): 1, ("", "court_filing"): 1,
                 ("https://www.nature.com/articles/x", ""): 2, ("https://ieeexplore.ieee.org/document/1", ""): 2,
                 ("https://spectrum.ieee.org/x", ""): 3, ("https://www.twz.com/x", ""): 3, ("https://en.wikipedia.org/wiki/X", ""): 3,
                 ("https://www.reddit.com/r/x", ""): 4, ("https://someblog.example/p", ""): 4, ("", ""): 5, ("https://x.com/a", "anonymous"): 5,
                 ("https://web.archive.org/web/2019/https://www.sec.gov/x", ""): 1}
        for (u, k), t in cases.items():
            self.assertEqual(provenance.source_tier(u, k)["tier"], t, (u, k))

    def test_override_needs_reason(self):
        with self.assertRaises(ValueError):
            provenance.source_tier("https://someblog.example/p", override=1)
        r = provenance.source_tier("https://someblog.example/p", override=2, override_reason="author is the named principal investigator")
        self.assertEqual((r["tier"], r["overridden"]), (2, True))
        g = EntityGraph()
        g.add_source("s", "https://www.reddit.com/r/x")
        self.assertEqual(g.sources["s"]["tier"]["tier"], 4)


class TestUnknownNodeAndEdges(unittest.TestCase):
    def test_unknown_node_fields(self):
        g = EntityGraph()
        p = g.add_entity("PATENT", "US10144532B2")
        u = g.add_unknown(p, "foreign family member?", expected_role="foreign equivalent", why_expected="strategic patents are often filed abroad",
                          what_missing="non-US family member", searches_run=["countryStatus table"],
                          possible_explanations=["no foreign filing"], next_searches=["Espacenet family"])
        g.add_unknown(p, "foreign family member?", searches_run=["Espacenet"])  # merge, never rename
        card = g.unknown_nodes()[0]
        for k in ("EXPECTED ROLE", "WHY EXPECTED", "WHAT IS MISSING", "SEARCHES RUN", "POSSIBLE EXPLANATIONS", "NEXT SEARCHES"):
            self.assertIn(k, card)
        self.assertEqual(card["SEARCHES RUN"], ["countryStatus table", "Espacenet"])
        self.assertEqual(g.nodes[u]["name"], "UNKNOWN NODE")
        bare = g.unknown_nodes() and g.add_unknown(p, "other hole")
        self.assertEqual(g.nodes[bare]["unknown_node"]["EXPECTED ROLE"], "NOT RECORDED")  # not filled with speculation

    def test_kernel_edge_examples(self):
        g = EntityGraph()
        g.add_source("s", URL)
        a, b = g.add_entity("PATENT", "A"), g.add_entity("PATENT", "B")
        with self.assertRaises(EdgeRejected):
            g.add_edge(a, b, "related", why="Both feel related to advanced technology.", source_id="s", date="2018", evidence_class="CORRELATED")
        with self.assertRaises(EdgeRejected):
            g.add_edge(a, b, "related", why="", source_id="s", date="2018", evidence_class="CORRELATED")
        g.add_edge(a, b, "same_inventor", why="Same inventor listed on both patents.", source_id="s", date="2018", evidence_class="DOCUMENTED")
        self.assertEqual(len(g.edges), 1)
        self.assertEqual(len(g.rejected), 2)


class TestMemory(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.ms = MemoryStore(Path(self.d.name) / "m.jsonl")

    def tearDown(self):
        self.d.cleanup()

    def test_append_only_contradiction_preserved(self):
        p = self.ms.path
        a = self.ms.upload(type="ENTITY", subject="Company B ownership", raw="Company A owned Company B.",
                           source={"kind": "kernel_example", "ref": "AXIOS_KERNEL.md §24 OLD ENTRY"}, evidence_class="DOCUMENTED", confidence=0.8, origin="primary")
        before = p.read_bytes()
        b = self.ms.upload(type="ENTITY", subject="Company B ownership", raw="Company C acquired Company B in 2024.",
                           source={"kind": "kernel_example", "ref": "AXIOS_KERNEL.md §24 NEW ENTRY"}, evidence_class="DOCUMENTED", confidence=0.8,
                           origin="primary", event_date="2024")
        self.assertTrue(p.read_bytes().startswith(before))  # earlier bytes untouched
        cs = self.ms.contradictions(a["id"])
        self.assertEqual(len(cs), 1)
        self.assertEqual({cs[0]["a"], cs[0]["b"]}, {a["id"], b["id"]})
        r = self.ms.recall("Company B ownership")
        self.assertEqual(len(r["items"]), 2)  # both preserved
        self.assertTrue(all(i["CONTRADICTIONS"] for i in r["items"]))
        self.assertTrue(self.ms.verify_chain()["ok"])

    def test_raw_analysis_fields_and_section23(self):
        m = self.ms.upload(type="patent memory", subject="NbTi coil", raw="Patent lists niobium-titanium superconducting coil.",
                           analysis="Potential relevance to high-field magnetic applications.", evidence_class="INFERRED",
                           source={"kind": "kernel_example", "ref": "AXIOS_KERNEL.md §25"}, confidence=0.4)
        v = self.ms.view(m["id"])
        for k in ("ID", "TYPE", "SOURCE", "TIMESTAMP", "PROVENANCE", "EVIDENCE CLASS", "CONFIDENCE", "RELATIONSHIPS", "LAST VERIFIED"):
            self.assertIn(k, v)
        self.assertNotEqual(v["RAW"], v["ANALYSIS"])
        self.assertEqual(v["LAST VERIFIED"], "NEVER")
        self.ms.verify(m["id"], {"kind": "patent", "url": URL})
        self.assertNotEqual(self.ms.view(m["id"])["LAST VERIFIED"], "NEVER")

    def test_claims_not_facts(self):
        with self.assertRaises(MemoryError_):  # evidential class without a source ref
            self.ms.upload(type="CLAIM", subject="x", raw="x happened", source={"kind": "operator"}, evidence_class="DOCUMENTED")
        with self.assertRaises(MemoryError_):  # operator claim cannot be stored as DOCUMENTED even with a ref
            self.ms.upload(type="CLAIM", subject="x", raw="x happened", source={"kind": "operator", "ref": "chat t939"}, evidence_class="DOCUMENTED")
        with self.assertRaises(MemoryError_):  # confidence must be evidence-derived
            self.ms.upload(type="CLAIM", subject="x", raw="x happened", source={"kind": "operator"}, confidence=0.9)
        with self.assertRaises(MemoryError_):
            self.ms.upload(type="RELATIONSHIP", subject="x", raw="a-b", source={"kind": "operator"}, relationships=[{"to": "mem:1", "why": ""}])
        m = self.ms.upload(type="CLAIM", subject="x", raw="x happened", source={"kind": "operator"})
        self.assertEqual(m["evidence_class"], "UNVERIFIED")

    def test_recall_labels(self):
        self.ms.upload(type="EVENT", subject="Op Tumbleweed window", raw="operators switched off Feb–May 2024",
                       source={"kind": "operator", "ref": "chat"}, origin="reconstructed", evidence_class="HYPOTHESIS")
        self.ms.upload(type="EVENT", subject="cache operator retired", raw="cache: operator retired",
                       source={"kind": "web", "url": "https://example.org/later-article"}, origin="later_reference", evidence_class="HYPOTHESIS")
        self.ms.upload(type="SEARCH", subject="inertial mass reduction search", raw="query run on searxng",
                       source={"kind": "operator"}, evidence_class="UNVERIFIED")
        self.ms.upload(type="PATENT", subject="US10144532B2", raw="Craft using an inertial mass reduction device",
                       source={"kind": "patent", "url": URL}, evidence_class="DOCUMENTED", origin="primary", confidence=1.0)
        self.assertEqual(self.ms.recall("US10144532B2")["items"][0]["label"], "EXACT HIT")
        self.assertEqual(self.ms.recall("Op Tumbleweed window")["items"][0]["label"], "RECONSTRUCTED MEMORY")
        self.assertEqual(self.ms.recall("cache operator retired")["items"][0]["label"], "LATER REFERENCE TO OLDER EVENT")
        self.assertEqual(self.ms.recall("inertial mass reduction search")["items"][0]["label"], "UNVERIFIED MEMORY")
        near = self.ms.recall("reduction device craft inertial")
        self.assertTrue(any(i["match"] == "NEAR MATCH" for i in near["items"]))
        self.assertEqual(self.ms.recall("zzz no such subject")["result"], NO_MEMORY)

    def test_tamper_detected(self):
        self.ms.upload(type="SOURCE", subject="s", raw="r", source={"kind": "web", "url": URL})
        self.ms.upload(type="SOURCE", subject="t", raw="r2", source={"kind": "web", "url": URL})
        lines = self.ms.path.read_text().splitlines()
        lines[0] = lines[0].replace('"raw": "r"', '"raw": "edited"')
        self.ms.path.write_text("\n".join(lines) + "\n")
        self.assertFalse(MemoryStore(self.ms.path).verify_chain()["ok"])

    def test_revision_keeps_old(self):
        a = self.ms.upload(type="ENTITY", subject="Acme", raw="Acme Inc", source={"kind": "web", "url": "https://a.example"})
        b = self.ms.upload(type="ENTITY", subject="Acme", raw="Acme Holdings Inc", source={"kind": "web", "url": "https://b.example"}, revises=a["id"])
        self.assertEqual(self.ms.view(a["id"])["REVISED BY"], [b["id"]])
        self.assertEqual(self.ms.contradictions(), [])
        self.assertEqual(len(self.ms.recall("Acme")["items"]), 2)


class TestSchemas(unittest.TestCase):
    def test_patent_mode_real_record(self):
        pm = schemas.patent_mode(REC)
        self.assertEqual(tuple(pm), schemas.PATENT_FIELDS)
        self.assertEqual(len(pm), 18)
        self.assertEqual(pm["INVENTOR"], ["Salvatore Cezar Pais"])
        self.assertTrue(pm["IPC CLASSIFICATION"].startswith(schemas.NL))
        self.assertTrue(str(pm["FOREIGN EQUIVALENTS"]).startswith(schemas.NL))
        self.assertTrue(pm["CLAIMS"].startswith("4 claims"))
        self.assertEqual(pm["KEY FIGURES"]["figure_images"], 2)

    def test_corporate_label(self):
        with self.assertRaises(ValueError):
            schemas.corporate_label("shell company")
        self.assertEqual(schemas.corporate_label("POSSIBLE INTERMEDIARY"), "POSSIBLE INTERMEDIARY")
        self.assertEqual(schemas.corporate_label("shell company", ["src:court-filing"]), "shell company")


class TestDriftPlaceholder(unittest.TestCase):
    def test_individual_is_not_a_shared_assignee(self):
        import disconfirm
        import synonyms
        a = {"publication_number": "A", "title": "Vehicle propulsion unit", "inventors": ["X One"], "assignee_original": ["Individual"],
             "cpc": [], "materials": ["superconducting"], "priority_date": "2019-01-01"}
        b = {"publication_number": "B", "title": "Inertial damper", "inventors": ["Y Two"], "assignee_original": ["Individual"],
             "cpc": [], "materials": ["superconducting"], "priority_date": "2021-01-01"}
        self.assertIsNone(synonyms.terminology_shift(a, b, disconfirm.same_org))


class TestDecode(unittest.TestCase):
    def test_utf8_without_charset_not_latin1(self):
        class R:  # requests-like response with no charset header (live run 2026-11-23 garbled CN inventor names this way)
            headers = {"content-type": "text/html"}
            content = "杨泽强".encode("utf-8")
            text = content.decode("latin-1")
        self.assertEqual(pivots._decode(R()), "杨泽强")


class TestAxiosCLI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name) / "run"

        def pf(pub):
            if pub == "US10144532B2":
                return {"status": "ok", "via": "fixture", "url": URL, "html": HTML, "record": pivots.parse_google_patent(HTML, URL)}
            return {"status": "error", "reason": "offline test"}
        h = Hunt("US10144532B2 inertial mass reduction craft", d, search_fn=lambda q, s: {"results": [], "rejected": [], "sources": []},
                 patent_fn=pf, verbose=False)
        h.run(2, full_scan=True, absence=True)
        hunt.post_checks(h, h.target)
        h.save(absence=True)
        cls.run_dir = d

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def _cli(self, *args):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = axios.main(list(args))
        return rc, buf.getvalue()

    def test_parse_kernel_syntax(self):
        self.assertEqual(axios.parse_command(["AXIOS // OSINT_RECON :: [US10144532B2]"])[:2], ("OSINT_RECON", "US10144532B2"))
        self.assertEqual(axios.parse_command(["timeline", "X"])[:2], ("TIMELINE", "X"))
        with self.assertRaises(SystemExit):
            axios.parse_command(["HACK", "x"])

    def test_recon_format(self):
        out = Path(self.tmp.name) / "recon"
        rc, txt = self._cli("OSINT_RECON", "US10144532B2 inertial mass reduction craft", "--from-run", str(self.run_dir), "--out", str(out))
        self.assertEqual(rc, 0)
        for h in (":: AXIOS RECON ::", "TARGET:", "HIGH SIGNAL:", "DOCUMENTED:", "CORRELATED:", "NEGATIVE SPACE:", "CONTRADICTIONS:",
                  "WEAK / NOISY:", "DISCONFIRMATION:", "NEXT MOVE:"):
            self.assertIn(h, txt)
        j = json.loads((out / "axios_recon.json").read_text())
        for k in ("TARGET", "OBSERVED", "DOCUMENTED", "CORRELATED", "INFERRED", "MISSING", "CONTRADICTIONS", "HYPOTHESES", "DISCONFIRMATION", "NEXT PIVOTS"):
            self.assertIn(k, j)
        self.assertEqual(j["GRAPH"]["edges_without_why"], 0)
        self.assertEqual(len(j["CONTRADICTIONS"]), 1)
        self.assertGreaterEqual(j["UNKNOWN_NODES"]["with_kernel_fields"], 3)
        self.assertTrue(any("H3" in h and "DISPROVEN" in h for h in j["HYPOTHESES"]))
        self.assertEqual(set(json.loads((self.run_dir / "run.json").read_text())["result"]["full_scan"]) - {"counts"},
                         {"HIGH SIGNAL", "RELATED", "POSSIBLE", "NOISE", "FALSE POSITIVES"})

    def test_other_commands(self):
        base = Path(self.tmp.name)
        for cmd, tgt in (("NEGATIVE_SPACE", "US10144532B2"), ("PATENT_HUNT", "US10144532B2"), ("TIMELINE", "US10144532B2"),
                         ("SOURCE_MAP", "US10144532B2"), ("ENTITY_GRAPH", "Salvatore Cezar Pais"), ("SHADOW_DRIFT_TRACE", "inertial mass reduction"),
                         ("CONTRADICTION_SCAN", "US10144532B2 expires"), ("DISCONFIRM", "US10144532B2")):
            rc, _ = self._cli(cmd, tgt, "--from-run", str(self.run_dir), "--out", str(base / cmd))
            self.assertEqual(rc, 0, cmd)
        j = json.loads((base / "ENTITY_GRAPH/entity_graph.json").read_text())
        self.assertEqual(j["mode_fields"]["PATENTS"], ["US10144532B2"])
        ph = json.loads((base / "PATENT_HUNT/patent_hunt.json").read_text())
        self.assertEqual(len(ph["patents"]["US10144532B2"]["fields"]), 18)
        sm = json.loads((base / "SOURCE_MAP/source_map.json").read_text())
        self.assertEqual(sm["tiers"], {"T1": 1})
        dr = json.loads((base / "SHADOW_DRIFT_TRACE/shadow_drift_trace.json").read_text())
        self.assertTrue(dr["search_vectors"] and all(v["label"] == "SEARCH SYNONYM" for v in dr["search_vectors"]))
        cs = json.loads((base / "CONTRADICTION_SCAN/contradiction_scan.json").read_text())
        self.assertEqual(len(cs["graph_contradictions"]), 1)

    def test_memory_cli(self):
        base = Path(self.tmp.name)
        mem = base / "mem.jsonl"
        rc, txt = self._cli("MEMORY_RECALL", "nothing here", "--memory", str(mem), "--out", str(base / "mr"))
        self.assertIn(NO_MEMORY, txt)
        item = {"type": "PATENT", "subject": "US10144532B2", "raw": REC["title"], "source": {"kind": "patent", "url": URL},
                "evidence_class": "DOCUMENTED", "origin": "primary", "confidence": 1.0}
        rc, txt = self._cli("MEMORY_UPLOAD", json.dumps(item), "--memory", str(mem), "--out", str(base / "mu"))
        self.assertEqual(rc, 0)
        rc, txt = self._cli("MEMORY_RECALL", "US10144532B2", "--memory", str(mem), "--out", str(base / "mr2"))
        self.assertIn("EXACT HIT", txt)


if __name__ == "__main__":
    unittest.main()
