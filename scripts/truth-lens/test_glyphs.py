"""AXIOGLYPH tests: determinism, round-trip, composition grammar, pattern mapping, glyph-space matching.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Offline. Synthesises the US10144532B2 / US10135366B2 sister fee-lapse patterns plus the Pais × Navy
co-occurrence motif the extractor emits, so CI does not need the deliverables folder.
"""

from __future__ import annotations

import hashlib
import tempfile
import time
import unittest
from pathlib import Path

import glyphs as G
import resonance as R
from test_resonance import _synth_lapse, _synth_unrelated

# Pinned so a change to the radical table / grammar / generator is a visible, reviewed diff.
LEXICON_N = 616
LEXICON_SHA = "5f199adc78fda7148fdc31a3a0b5a70b2a5fb33bdfab85ea9cd48f6cdbd1f6c6"


def _motif() -> dict:
    return R.make_pattern(
        "COOCCURRENCE_MOTIF", "Salvatore Cezar Pais × The United States Of America As Represented By The Secretary Of The Navy",
        "Salvatore Cezar Pais is inventor and The United States Of America As Represented By The Secretary Of The Navy is assignee on "
        "US10135366B2, US10144532B2",
        {"motif": "same inventor + same assignee across patents", "member_count": 2, "assignee_type": "AGENCY",
         "name_variants": "Salvatore Cezar Pais", "variant_merge": ""},
        [{"record": "edge", "from": "person:pais", "to": "patent:US10144532B2", "relation": "inventor_of", "why": "inventor field"}],
        "DOCUMENTED", "synth", R.shape_tokens("inventor assignee cooccurrence agency"))


SISTER_A = _synth_lapse("US10144532B2", "2036-09-28", "2022-12-04")
SISTER_B = _synth_lapse("US10135366B2", "2037-08-15", "2022-11-20")


class TestRadicals(unittest.TestCase):
    def test_inventory(self):
        self.assertGreaterEqual(len(G.RADICALS), 60)
        self.assertLess(len(G.RADICALS), 128)  # one byte each in the pack codec
        self.assertEqual(set(G.fam("STATE")), {"OBSERVED", "DOCUMENTED", "SOURCE_BACKED", "IMPLEMENTED", "TESTED", "DEPLOYED",
                                               "CORRELATED", "INFERRED", "HYPOTHESIS", "UNVERIFIED_MECHANISM", "UNVERIFIED", "DISPROVEN"})
        for need in ("CLAIM", "PERSON", "PATENT", "MONEY", "EVENT", "ABSENCE", "CONTRA", "GAP", "LAPSE", "WHY", "KIN"):
            self.assertIn(need, G.RADICALS)

    def test_every_radical_draws_uniquely(self):
        sigs = [G.stroke_signature(r) for r in G.RADICALS]
        self.assertEqual(len(sigs), len(set(sigs)))

    def test_vector_round_trip_and_pure_strokes(self):
        for rid in G.RADICALS:
            v = G.radical_vector(rid)
            self.assertEqual(G.vector_to_radical(v), rid)
            self.assertEqual(G.strokes_for_vector(v), G.strokes_for_vector(list(v)))

    def test_shared_feature_is_a_shared_stroke(self):
        # LAPSE and EXPIRY are both 'terminal' → both carry the right-wall stroke
        wall = ("line", 0.96, 0.08, 0.96, 0.92)
        for rid in ("LAPSE", "EXPIRY", "CLOSED"):
            self.assertTrue(any(s[:5] == wall for s in G.radical_strokes(rid)), rid)
        self.assertFalse(any(s[:5] == wall for s in G.radical_strokes("ORIGIN")))
        # negative feature → dashed strokes (absence is drawn as absence)
        self.assertTrue(all(s[-1] for s in G.radical_strokes("ABSENCE") if s[-2] != "serif"))


class TestGrammar(unittest.TestCase):
    def test_type_checks(self):
        with self.assertRaises(G.GlyphError):
            G.L("GRADE", ["PATENT"])            # GRADE takes CLAIM only
        with self.assertRaises(G.GlyphError):
            G.L("CONTRA", ["PATENT"], "OPEN CLOSED")  # exclusive modifiers
        with self.assertRaises(G.GlyphError):
            G.L("COOCCUR", ["PERSON"])          # arity 2..6
        with self.assertRaises(G.GlyphError):
            G.parse("NOTASTATE[CONTRA/PATENT]")
        with self.assertRaises(G.GlyphError):
            G.parse("[CONTRA/PATENT")

    def test_canonical_forms(self):
        a = G.L("CONTRA LAPSE EXPIRY", ["PATENT", "MONEY"], "SAMESRC OPEN")
        b = G.L("CONTRA EXPIRY LAPSE", ["MONEY", "PATENT"], "OPEN SAMESRC")
        self.assertEqual(a, b)
        self.assertNotEqual(G.L("LAPSE CONTRA", ["PATENT"]), G.L("CONTRA LAPSE", ["PATENT"]))  # primary head is meaningful
        d1, d2 = G.L("DRIFT", ["TERM", "TERM"]), G.L("CITE", ["PATENT", "PAPER"])
        self.assertNotEqual(d2, G.L("CITE", ["PAPER", "PATENT"]))  # ordered head keeps argument order
        self.assertEqual(G.serialize(d1), "[DRIFT/TERM+TERM]")
        x, y = G.L("LAPSE", ["PATENT"]), G.L("GAP", ["PATENT"])
        self.assertEqual(G.C(x, "KIN", y), G.C(y, "KIN", x))        # symmetric relation
        self.assertNotEqual(G.C(x, "PRECEDE", y), G.C(y, "PRECEDE", x))

    def test_nested_composition_round_trip(self):
        inner = G.L("CONTRA LAPSE EXPIRY", ["PATENT", "MONEY"], "OPEN")
        sig = G.validate(G.Logo(("COOCCUR",), (inner, G.L("GAP", ["PATENT", "EVENT"]), G.L("ABSENCE", ["FILING", "PLACE"], "FOREIGN")), (), "INFERRED"))
        s = G.serialize(sig)
        self.assertTrue(s.startswith("INFERRED[COOCCUR/[ABSENCE/FILING+PLACE^FOREIGN]+"))
        self.assertEqual(G.parse(s), sig)
        self.assertEqual(G.unpack(G.pack(sig)), sig)
        self.assertTrue(G.ids(sig).startswith(G.IDS_ENC))
        self.assertIn(chr(G.RADICALS["LAPSE"].codepoint), G.ids(sig))

    def test_lapse_plus_sister_compound(self):
        lapse = G.L("CONTRA LAPSE EXPIRY", ["PATENT", "MONEY"], "OPEN SAMESRC Q3", "DOCUMENTED")
        comp = G.C(lapse, "KIN", lapse, "HYPOTHESIS")
        self.assertEqual(G.serialize(comp), f"HYPOTHESIS({G.serialize(lapse)}~KIN~{G.serialize(lapse)})")
        self.assertIn("sister / same family", G.gloss(comp))
        self.assertEqual(G.parse(G.serialize(comp)), comp)


class TestDeterminismAndRoundTrip(unittest.TestCase):
    def test_lexicon_size_roundtrip_and_typing(self):
        lex = G.generate_lexicon()
        self.assertGreaterEqual(len(lex), 300)
        self.assertEqual(len(lex), LEXICON_N)
        self.assertEqual(len({e["text"] for e in lex}), len(lex))
        self.assertEqual(len({e["codepoint"] for e in lex}), len(lex))
        for e in lex:
            g = G.parse(e["text"])
            self.assertEqual(G.serialize(g), e["text"])
            self.assertEqual(G.unpack(bytes.fromhex(e["pack_hex"])), g)
            self.assertEqual(G.validate(g), g)

    def test_lexicon_deterministic(self):
        self.assertEqual(G.lexicon_sha(G.generate_lexicon()), G.lexicon_sha(G.generate_lexicon()))
        self.assertEqual(G.lexicon_sha(G.generate_lexicon()), LEXICON_SHA)

    def test_svg_and_png_deterministic(self):
        g = G.L("CONTRA LAPSE EXPIRY", ["PATENT", "MONEY"], "OPEN SAMESRC Q3", "DOCUMENTED")
        self.assertEqual(G.to_svg(g), G.to_svg(G.parse(G.serialize(g))))
        with tempfile.TemporaryDirectory() as td:
            a, b = G.to_png(g, Path(td) / "a.png"), G.to_png(g, Path(td) / "b.png")
            self.assertEqual(hashlib.sha256(a.read_bytes()).hexdigest(), hashlib.sha256(b.read_bytes()).hexdigest())
            w1, w2 = G.render_wav(g, Path(td) / "a.wav"), G.render_wav(g, Path(td) / "b.wav")
            self.assertEqual(w1.read_bytes(), w2.read_bytes())

    def test_different_glyphs_draw_differently(self):
        lex = G.generate_lexicon()[:200]
        svgs = {G.to_svg(G.parse(e["text"]), title="") for e in lex}
        self.assertEqual(len(svgs), len(lex))

    def test_capacity_counts(self):
        cap = G.capacity()
        self.assertGreater(cap["depth1_well_typed"], 48000)  # a Chinese-scale space exists; the lexicon only fills attested cells
        self.assertEqual(cap["radicals"], len(G.RADICALS))


class TestPatternGlyphs(unittest.TestCase):
    def test_sisters_share_a_logoform(self):
        ga, gb = G.glyph_for_pattern(SISTER_A), G.glyph_for_pattern(SISTER_B)
        self.assertEqual(ga, gb)
        self.assertEqual(G.serialize(ga), "DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN,Q3,SAMESRC]")
        gu = G.glyph_for_pattern(_synth_unrelated())
        self.assertEqual(G.serialize(gu), "CORRELATED[DRIFT/TERM+TERM]")
        s_same, s_diff = G.similarity(ga, gb)["glyph"], G.similarity(ga, gu)["glyph"]
        self.assertEqual(s_same, 1.0)
        self.assertLess(s_diff, 0.3)

    def test_compound_relation_kin_vs_echo(self):
        field = [SISTER_A, SISTER_B, _motif()]
        self.assertEqual(G.relation_for(SISTER_A, SISTER_B, field), "KIN")
        self.assertEqual(G.relation_for(SISTER_A, SISTER_B, [SISTER_A, SISTER_B]), "ECHO")
        comp = G.compound_for_match(SISTER_A, SISTER_B, field)
        self.assertEqual(comp.frame, "HYPOTHESIS")
        self.assertEqual(comp.rel, "KIN")

    def test_glyph_floor_separates(self):
        pats = [SISTER_A, SISTER_B, _synth_unrelated(), _motif()]
        gl = [G.glyph_for_pattern(p) for p in pats]
        fl = G.glyph_noise_floor(gl)
        self.assertGreater(G.similarity(gl[0], gl[1], G.idf(gl))["glyph"], fl["floor"])
        self.assertLess(G.similarity(gl[0], gl[2], G.idf(gl))["glyph"], fl["floor"])


class TestResonanceIntegration(unittest.TestCase):
    def test_run_field_glyph_space(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            pats = [SISTER_A, SISTER_B, _synth_unrelated(), _motif()]
            s = R.run_field(pats, td, td / "mem.jsonl", "US10144532B2", render=False)
            gs = s["glyph_space"]
            self.assertEqual(gs["n_patterns"], 4)
            kin = [c for c in gs["compounds"] if "~KIN~" in c["compound"]]
            self.assertTrue(kin, gs["compounds"])
            self.assertEqual(kin[0]["label"], "HYPOTHESIS")
            m = next(m for m in s["matches_above_floor"] if {m["a_subject"], m["b_subject"]} == {"US10144532B2", "US10135366B2"})
            self.assertEqual(m["channels"], "BOTH")
            self.assertIn("LAPSE", m["glyph"]["shared_radicals"])
            self.assertFalse(m["proposal"]["promoted"])
            # memory recall in glyph space: the sister comes back first, by shared radicals
            rm = R.ResonanceMemory(td / "mem.jsonl")
            rows = rm.recall_by_glyph(SISTER_A["id"], k=3)
            self.assertEqual(rows[0]["key"], SISTER_B["id"])
            self.assertTrue(rows[0]["above_floor"])
            self.assertEqual(rm.recall_by_glyph("pat:doesnotexist"), [])
            board = (td / "board.html").read_text()
            self.assertIn("compound ⟦HYPOTHESIS(", board)

    def test_glyph_command(self):
        import axios
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            R.run_field([SISTER_A, SISTER_B, _synth_unrelated()], td / "res", td / "mem.jsonl", "t", render=False)
            r = axios.glyph_cmd("DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]", td / "g", td / "mem.jsonl")
            self.assertEqual(r["glyph"], "DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]")
            self.assertTrue((td / "g" / "glyph.svg").exists())
            self.assertIn(r["recall_glyph_space"][0]["key"], {SISTER_A["id"], SISTER_B["id"]})
            self.assertEqual(axios.glyph_cmd("pat:nope", td / "g2", td / "mem.jsonl")["result"], "NO VERIFIED MEMORY FOUND")
            lx = axios.glyph_cmd("LEXICON", td / "lex", td / "mem.jsonl")
            self.assertGreaterEqual(lx["attested"], 2)
            self.assertTrue((td / "lex" / "lexicon.json").exists())
            self.assertEqual(axios.parse_command(["AXIOS // GLYPH :: [GAP/PATENT]"])[1], "[GAP/PATENT]")


class TestSpeed(unittest.TestCase):
    def test_fast_path_and_compactness(self):
        lex = [G.parse(e["text"]) for e in G.generate_lexicon()]
        b = [G.bits(g) for g in lex]
        t = time.perf_counter()
        n = 0
        for x in b:
            for y in b[:200]:
                G.fast_sim(x, y)
                n += 1
        dt = time.perf_counter() - t
        self.assertGreater(n / dt, 200_000)  # loose: CI machines vary; measured ≫ 1M/s on the box
        g = G.glyph_for_pattern(SISTER_A)
        self.assertLessEqual(len(G.pack(g)), 16)
        self.assertLess(len(G.pack(g)), len(SISTER_A["summary"]) / 3)


if __name__ == "__main__":
    unittest.main()
