"""Resonance pattern engine tests + ENGAGEMENT_ONLY spoof gate.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Offline. Uses the real US10144532B2 OSINT_RECON deliverable when present; otherwise
synthesises two sister-lapse patterns with the same shape tokens the extractor would emit.
"""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path

import numpy as np

import engagement
import evidence as ev
import resonance as R

RUN = Path("/workspace/deliverables/truth-lens/axios/osint_recon/US10144532B2")
HAS_RUN = (RUN / "hunt" / "graph.json").exists() or (RUN / "graph.json").exists()


def _synth_lapse(subj: str, expires: str, lapsed: str) -> dict:
    return R.make_pattern(
        "CONTRADICTION_SHAPE", subj,
        f"{subj}: expires {expires} vs lapsed {lapsed} (OPEN)",
        {"topic": "<ID> end-of-term date",
         "a_evidence": f"legal status field: 'Expired - Fee Related , expires <DATE> '",
         "b_evidence": "legal event FP 'Lapsed due to failure to pay maintenance fee'",
         "same_source": True, "status": "OPEN", "span_years": abs(int(expires[:4]) - int(lapsed[:4])),
         "a_year": int(expires[:4]), "b_year": int(lapsed[:4])},
        [{"record": "contradiction", "id": f"c:{subj}", "url": f"https://patents.google.com/patent/{subj}/en",
          "quote": "legal event FP"}],
        "DOCUMENTED", "synth",
        R.shape_tokens("end term date legal status Expired Fee Related expires legal event FP Lapsed failure pay maintenance fee OPEN"))


def _synth_unrelated() -> dict:
    return R.make_pattern(
        "TERMINOLOGY_DRIFT", "inertial mass reduction → vacuum polarization",
        "terminology shift 'inertial mass reduction' → 'vacuum polarization'",
        {"from_term": "inertial mass reduction", "to_term": "vacuum polarization", "state": "CORRELATED"},
        [{"record": "drift", "file": "synth"}],
        "CORRELATED", "synth",
        R.shape_tokens("terminology drift inertial mass reduction vacuum polarization"))


class TestEncoding(unittest.TestCase):
    def test_determinism(self):
        p = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04")
        a, b = R.encode(p), R.encode(p)
        self.assertEqual(a["sha256"], b["sha256"])
        self.assertEqual(a["unit"], b["unit"])
        self.assertEqual(a["spiral"]["magnitude"], b["spiral"]["magnitude"])

    def test_round_trip(self):
        p = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04")
        e = R.encode(p)
        back = R.decode_series(e["spiral"])
        self.assertTrue(np.allclose(back, e["series"], atol=1e-9))

    def test_ids_stripped(self):
        self.assertNotIn("10144532", R.strip_ids("US10144532B2 expires 2036-09-28"))
        self.assertIn("<ID>", R.strip_ids("US10144532B2 expires 2036-09-28"))
        self.assertIn("<DATE>", R.strip_ids("US10144532B2 expires 2036-09-28"))


class TestMatch(unittest.TestCase):
    def setUp(self):
        self.a = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04")
        self.b = _synth_lapse("US10135366B2", "2037-08-15", "2022-11-20")
        self.c = _synth_unrelated()
        self.field = [{"pattern": p, "encoding": R.encode(p)} for p in (self.a, self.b, self.c)]
        self.nf = R.noise_floor([x["encoding"] for x in self.field], [x["pattern"] for x in self.field])

    def test_sisters_above_noise_unrelated_below(self):
        floor = self.nf["floor"]
        sister = R.similarity(self.field[0]["encoding"], self.field[1]["encoding"])["score"]
        other = R.similarity(self.field[0]["encoding"], self.field[2]["encoding"])["score"]
        self.assertGreater(sister, floor, f"sister score {sister} should beat floor {floor}")
        self.assertGreater(sister, 0.9)
        self.assertLessEqual(other, floor + 0.05, f"unrelated {other} should sit near/under floor {floor}")
        self.assertLess(other, sister - 0.3)

    def test_why_and_shared(self):
        rows = R.match(self.field[0], self.field, self.nf["floor"])
        sister = next(r for r in rows if r["b_subject"] == "US10135366B2")
        self.assertTrue(sister["above_floor"])
        self.assertIn("kind:CONTRADICTION_SHAPE", sister["shared_features"])
        self.assertIn("WHY ARE THESE CONNECTED?", sister["why_connected"])
        self.assertEqual(sister["proposal"]["label"], "HYPOTHESIS")
        self.assertFalse(sister["proposal"]["promoted"])


@unittest.skipUnless(HAS_RUN, "live recon deliverable not present")
class TestRealRecon(unittest.TestCase):
    def test_extract_and_sister_match(self):
        pats = R.extract_from_run(RUN)
        kinds = {p["kind"] for p in pats}
        self.assertIn("CONTRADICTION_SHAPE", kinds)
        self.assertIn("NEGATIVE_SPACE_SIGNATURE", kinds)
        self.assertIn("TIMELINE_GAP", kinds)
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            s = R.run_field(pats, td, td / "mem.jsonl", "US10144532B2", render=False)
            floor = s["noise_floor"]["floor"]
            sisters = [m for m in s["matches_above_floor"]
                       if m["kind_a"] == "CONTRADICTION_SHAPE" and {m["a_subject"], m["b_subject"]} == {"US10144532B2", "US10135366B2"}]
            self.assertEqual(len(sisters), 1)
            self.assertGreater(sisters[0]["score"], floor)
            self.assertGreater(sisters[0]["score"], 0.95)
            self.assertEqual(sisters[0]["proposal"]["label"], "HYPOTHESIS")
            self.assertFalse(sisters[0]["proposal"]["promoted"])
            # cross-kind max stays below the sister score
            self.assertLess(s["cross_kind_baseline"]["cross_kind_max"], sisters[0]["score"] - 0.5)


class TestNoPromotion(unittest.TestCase):
    def test_board_confirmed_refuses_without_source(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            rm = R.ResonanceMemory(td / "m.jsonl")
            p = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04")
            rm.remember(p, R.encode(p))
            with self.assertRaises(ev.SilentPromotion):
                rm.set_status(p["id"], "CONFIRMED", "score looks high")
            with self.assertRaises(ev.SilentPromotion):
                rm.set_status(p["id"], "CONFIRMED", "matched", by_source="pat:abc")
            rm.set_status(p["id"], "CONFIRMED", "USPTO PAIR confirms FP", by_source="https://patentcenter.uspto.gov/…")
            self.assertEqual(rm.board_events()[-1]["column"], "CONFIRMED")

    def test_propose_stays_hypothesis(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            rm = R.ResonanceMemory(td / "m.jsonl")
            a, b = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04"), _synth_lapse("US10135366B2", "2037-08-15", "2022-11-20")
            for p in (a, b):
                rm.remember(p, R.encode(p))
            field = rm.patterns()
            floor = R.noise_floor([x["encoding"] for x in field], [x["pattern"] for x in field])["floor"]
            row = R.match(field[0], field, floor)[0]
            stored = rm.propose(row)
            self.assertEqual(stored["evidence_class"], "HYPOTHESIS")
            with self.assertRaises(ev.SilentPromotion):
                R.ResonanceMemory.promote_hypothesis(row["proposal"]["hypothesis"], "DOCUMENTED")
            with self.assertRaises(ev.SilentPromotion):
                R.ResonanceMemory.promote_hypothesis(row["proposal"]["hypothesis"], "DOCUMENTED", new_source_ids=[])
            ok = R.ResonanceMemory.promote_hypothesis(row["proposal"]["hypothesis"], "DOCUMENTED",
                                                     new_source_ids=["src:uspto-pair"])
            self.assertEqual(ok.state, "DOCUMENTED")


class TestEngagementGate(unittest.TestCase):
    def test_research_path_never_spoofs(self):
        h, g = engagement.build_headers(engagement=False)
        self.assertEqual(h["User-Agent"], engagement.RESEARCH_UA)
        self.assertEqual(h["X-Truth-Lens-Mode"], "RESEARCH")
        self.assertFalse(g.allowed)

    def test_stage1_locked_by_default(self):
        os.environ.pop("TRUTH_LENS_ENGAGEMENT_SPOOF", None)
        h, g = engagement.build_headers(engagement=True, target="example.com", attestation="authorized under scope x")
        self.assertFalse(g.allowed)
        self.assertEqual(g.stage, 1)
        self.assertEqual(h["User-Agent"], engagement.RESEARCH_UA)
        self.assertEqual(h["X-Truth-Lens-Mode"], "RESEARCH")

    def test_full_ladder(self):
        with tempfile.TemporaryDirectory() as td:
            scope = {"id": "eng-1", "active": True, "authorizedTargets": ["lab.example"],
                     "startsAt": "2020-01-01T00:00:00+00:00", "endsAt": "2099-01-01T00:00:00+00:00"}
            path = Path(td) / "scope.json"
            path.write_text(json.dumps(scope))
            os.environ["TRUTH_LENS_ENGAGEMENT_SPOOF"] = "1"
            try:
                # stage 3 missing attestation
                h, g = engagement.build_headers(engagement=True, scope_path=path, target="lab.example", attestation="")
                self.assertFalse(g.allowed); self.assertEqual(g.stage, 3)
                # target not in scope
                h, g = engagement.build_headers(engagement=True, scope_path=path, target="other.example",
                                                attestation="authorized under scope eng-1")
                self.assertFalse(g.allowed); self.assertEqual(g.stage, 2)
                # strict default (t967u): the typed phrase alone is refused
                os.environ.pop("TRUTH_LENS_GLYPH_ATTEST", None)
                h, g = engagement.build_headers(engagement=True, scope_path=path, target="lab.example",
                                                attestation="authorized under scope eng-1")
                self.assertFalse(g.allowed); self.assertEqual(g.stage, 3); self.assertIn("stage3_glyph", g.reason)
                self.assertEqual(h["User-Agent"], engagement.RESEARCH_UA)
                # ok with a priest-signed token (throwaway test master via env, never the family key)
                import glyph_private as GP
                os.environ["AXIOGLYPH_MASTER_KEY"] = hashlib.sha256(b"test-resonance master").hexdigest()
                tok = GP.attest(GP.PriestGate(GP.load_master()).issue("AXIOS"), "engagement", "lab.example", "eng-1")
                h, g = engagement.build_headers(engagement=True, scope_path=path, target="lab.example",
                                                attestation="authorized under scope eng-1", glyph_token=tok,
                                                config={"mint_uuid": True})
                self.assertTrue(g.allowed, g.reason)
                self.assertEqual(h["X-Truth-Lens-Mode"], "ENGAGEMENT_ONLY")
                self.assertNotEqual(h["User-Agent"], engagement.RESEARCH_UA)
                self.assertIn("X-Engagement-Session", h)
                # explicit legacy opt-out keeps the old phrase-only behaviour, and says so
                os.environ["TRUTH_LENS_GLYPH_ATTEST"] = "0"
                h, g = engagement.build_headers(engagement=True, scope_path=path, target="lab.example",
                                                attestation="authorized under scope eng-1")
                self.assertTrue(g.allowed); self.assertIn("legacy_phrase_mode", g.reason)
            finally:
                for k in ("TRUTH_LENS_ENGAGEMENT_SPOOF", "TRUTH_LENS_GLYPH_ATTEST", "AXIOGLYPH_MASTER_KEY"):
                    os.environ.pop(k, None)


class TonePartialsTest(unittest.TestCase):
    """The hub pattern board labels each card's tone from these partials; they must match render_wav."""

    def test_partials_follow_render_wav_mapping(self):
        import anchors
        mag = [9.0, 0.5, 3.0, 0.1, 2.0, 0.0, 1.0, 0.25]
        parts = anchors.tone_partials(mag)
        self.assertEqual([p["bin"] for p in parts], [2, 4, 6, 1, 7])
        self.assertAlmostEqual(parts[0]["hz"], round(110.0 * 2 ** (2 / 12.0), 2))
        self.assertEqual(parts[0]["amp"], 1.0)
        self.assertTrue(all(0 < p["amp"] <= 1.0 for p in parts))

    def test_degenerate_spectrum(self):
        import anchors
        self.assertEqual(anchors.tone_partials([1.0]), [])
        flat = anchors.tone_partials([0.0, 0.0, 0.0])
        self.assertTrue(all(p["amp"] == 1.0 for p in flat))


if __name__ == "__main__":
    unittest.main()
