"""Section glyphs + codebook coding: determinism, exact round trip, key gate, nesting, measured ratios."""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import glyph_private as GP  # noqa: E402
import glyph_sections as S  # noqa: E402
import glyphs as GL  # noqa: E402
import resonance as R  # noqa: E402

FIX = Path(__file__).resolve().parent / "fixtures" / "runs" / "US10144532B2"


def corpus():
    return [GL.glyph_for_pattern(p) for p in R.extract_from_run(FIX)]


def ring(agent="AXIOS"):
    return GP.PriestGate(hashlib.sha256(b"test master").digest()).issue(agent)


class TestSections(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.TemporaryDirectory()
        self.store = S.SectionStore(Path(self.td.name) / "s.jsonl")
        self.c = corpus()
        self.cb = S.attested_codebook(self.c)

    def tearDown(self):
        self.td.cleanup()

    def test_corpus_present(self):
        self.assertGreaterEqual(len(self.c), 20)

    def test_body_round_trip_exact_both_codebooks(self):
        for cb in (S.public_codebook(), self.cb):
            back = S.decode_body(S.encode_body(self.c, cb), cb)
            self.assertEqual(back, [GL.canonical(g) for g in self.c])

    def test_deterministic(self):
        self.assertEqual(S.encode_body(self.c, self.cb), S.encode_body(corpus(), S.attested_codebook(corpus())))
        a = self.store.put(self.c, ring(), self.cb)
        b = self.store.put(self.c, ring(), self.cb)
        self.assertEqual(a["handle"], b["handle"])
        self.assertEqual(len(self.store.path.read_text().splitlines()), 1)

    def test_section_expand_exact_and_key_gated(self):
        s = self.store.put(self.c, ring(), self.cb, "ch1")
        self.assertEqual(s["glyph"], "[CUE/SECTION^CARTOUCHE,PRIVATE,SUBST]")
        self.assertEqual(S.flatten(self.store.expand(s["handle"], ring(), self.cb)), [GL.canonical(g) for g in self.c])
        with self.assertRaises(GP.PrivateError):
            self.store.expand(s["handle"], ring("random-agent"), self.cb)
        other = GP.PriestGate(hashlib.sha256(b"other family").digest()).issue("AXIOS")
        with self.assertRaises(S.SectionError):
            self.store.expand(s["handle"], other, self.cb)

    def test_nested_book(self):
        half = len(self.c) // 2
        a = self.store.put(self.c[:half], ring(), self.cb)
        b = self.store.put(self.c[half:], ring(), self.cb)
        book = self.store.put([a["ref"], b["ref"]], ring(), self.cb, "book")
        tree = self.store.expand(book["handle"], ring(), self.cb)
        self.assertEqual([t[0] for t in tree], ["SECTION", "SECTION"])
        self.assertEqual(S.flatten(tree), [GL.canonical(g) for g in self.c])

    def test_codebook_mismatch_and_tamper(self):
        body = S.encode_body(self.c, self.cb)
        with self.assertRaises(S.SectionError):
            S.decode_body(body, S.public_codebook())
        with self.assertRaises(S.SectionError):
            S.decode_body(body + b"\x00", self.cb)

    def test_measured_ratios_honest(self):
        m = S.measure(self.c, "fixture")
        b = m["bytes"]
        self.assertLess(b["codebook_attested"], b["pack"])           # dictionary coding helps on repeats
        self.assertGreaterEqual(b["codebook_attested"], b["order0_entropy_bound"] - 1)  # cannot beat entropy much
        self.assertGreater(b["codebook_attested_plus_model"], b["codebook_attested"])  # shipping the model costs
        self.assertEqual(b["section_reference"], len(GL.pack(S.SECTION_GLYPH)) + S.HANDLE_LEN)
        self.assertGreater(m["ratio_vs_text"]["codebook_attested"], 10)

    def test_novel_content_costs_full(self):
        # glyphs outside every codebook are escaped in full: body ≥ sum of pack sizes
        novel = [GL.L("ORIGIN", ["PATENT"], "Q1 BLOCKED"), GL.L("LAPSE", ["SITE"], "Q3")]
        cb = S.Codebook(("[ABSENCE/SITE]",))
        body = S.encode_body(novel, cb)
        self.assertGreaterEqual(len(body), sum(len(GL.pack(g)) for g in novel))
        self.assertEqual(S.decode_body(body, cb), [GL.canonical(g) for g in novel])


if __name__ == "__main__":
    unittest.main()
