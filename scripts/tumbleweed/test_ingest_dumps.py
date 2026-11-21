#!/usr/bin/env python3
"""Unit tests for scripts/tumbleweed/ingest_dumps.py. Designed by Christian Wilford (s3v3n)."""
from __future__ import annotations

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(HERE))

import ingest_dumps as m  # noqa: E402

FIXTURES = REPO / "tests/fixtures/tumbleweed-dumps"


class NormalizeTests(unittest.TestCase):
    def test_bom_and_crlf(self):
        raw = (FIXTURES / "dump-a.txt").read_bytes()
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        self.assertIn(b"\r\n", raw)
        n = m.normalize_bytes(raw)
        self.assertTrue(n["bom_stripped"])
        self.assertGreater(n["crlf_converted"], 0)
        self.assertNotIn("\r", n["text"])
        self.assertFalse(n["text"].startswith("\ufeff"))
        self.assertIn("Axiom", n["text"])


class SecretTests(unittest.TestCase):
    def test_redacts_keys_but_not_literary_secret(self):
        text = (
            "sk-abcdefghijklmnopqrstuvwxyz012345.forged\n"
            "api_key=ghp_notreallybutlongenoughTOKEN99.forged\n"
            "the secret: enough said about ordinary prose\n"
        )
        out, ev = m.redact_secrets(text)
        kinds = {e["kind"] for e in ev}
        self.assertIn("openai-like-sk", kinds)
        self.assertTrue(any(k in kinds for k in ("github-pat-classic", "api-key-assignment")))
        self.assertNotIn("sk-abcdefghijklmnopqrstuvwxyz012345.forged", out)
        self.assertIn("secret: enough", out)
        self.assertIn("[REDACTED:", out)
        # no secret values in the event records
        blob = json.dumps(ev)
        self.assertNotIn("sk-abcdefghijklmnopqrstuvwxyz012345.forged", blob)
        self.assertNotIn("ghp_notreallybutlongenoughTOKEN99.forged", blob)

    def test_loose_hit_counted_when_not_redacted(self):
        original = "the secret: enough said about ordinary prose\n"
        redacted, ev = m.redact_secrets(original)
        self.assertEqual(ev, [])
        self.assertEqual(redacted, original)
        self.assertEqual(m.loose_hits_not_redacted(original, redacted), 1)


class AnnotationPatentDateTests(unittest.TestCase):
    def test_contested_terms_annotated_not_rewritten(self):
        text = "I am named ‘Axiom’. The Shadow Veil wording is contested."
        anns = m.contested_annotations(text)
        terms = {a["term"]: a for a in anns}
        self.assertIn("Axiom", terms)
        self.assertIn("Shadow Veil", terms)
        self.assertIn("AXIOS", terms["Axiom"]["annotation"])
        self.assertIn("Shadow Reclamation", terms["Shadow Veil"]["annotation"])
        # source text is not rewritten by annotation
        self.assertIn("Axiom", text)
        self.assertIn("Shadow Veil", text)

    def test_patents_and_dates(self):
        self.assertIn("US5981795", m.extract_patents("Patent US5981795 is cited"))
        self.assertIn("US7128559", m.extract_patents("mentions Patent US7128559"))
        self.assertEqual(m.parse_date_value("2024-10-13"), "2024-10-13")
        self.assertIsNone(m.parse_date_value("[Insert Date]"))
        self.assertEqual(m.parse_date_value("October 13, 2024"), "2024-10-13")


class DedupeAndIngestTests(unittest.TestCase):
    def test_dedupe_skips_second_copy(self):
        para = (
            "This unique paragraph from file A talks about Lockheed Martin and niobium research claims.\n"
            "It is long enough to be treated as a substantial paragraph for dedupe purposes and should survive."
        )
        seen: set[str] = set()
        kept1, u1, d1 = m.dedupe_text(para, seen)
        kept2, u2, d2 = m.dedupe_text(para, seen)
        self.assertGreater(u1, 0)
        self.assertEqual(d1, 0)
        self.assertIn("Lockheed", kept1)
        self.assertEqual(u2, 0)
        self.assertGreater(d2, 0)
        self.assertFalse(kept2.strip())

    def test_full_ingest_on_fixtures(self):
        expected = m.parse_sha256sums((FIXTURES / "SHA256SUMS").read_text())
        result = m.ingest_dir(FIXTURES, expected_sha256=expected)
        report = result["report"]
        recs = result["records"]
        self.assertGreaterEqual(report["records"]["kept"], 2)
        # dump-b should keep only its unique paragraph (the shared one is a dup)
        by = report["records"]["by_source_file"]
        self.assertGreater(by["dump-a.txt"], 0)
        self.assertGreater(by["dump-b.txt"], 0)
        self.assertGreater(report["dedupe"]["duplicate_paragraphs_skipped"], 0)
        # Axiom / Shadow Veil annotated, text still contains the original words
        self.assertGreater(report["annotations"]["Axiom"]["count"], 0)
        self.assertGreater(report["annotations"]["Shadow Veil"]["count"], 0)
        joined = "\n".join(r["text"] for r in recs)
        self.assertIn("Axiom", joined)
        self.assertIn("Shadow Veil", joined)
        self.assertNotIn("lore", joined.lower())
        # secrets redacted, values absent from records and report
        self.assertGreaterEqual(report["secrets"]["redacted_count"], 1)
        blob = json.dumps({"records": recs, "report": report})
        self.assertNotIn("sk-abcdefghijklmnopqrstuvwxyz012345.forged", blob)
        self.assertIn("[REDACTED:", joined)
        # dates: real date kept, placeholder ignored
        dates = {r["source_date"] for r in recs}
        self.assertIn("2024-10-13", dates)
        self.assertTrue(all(d != "[Insert Date]" for d in dates))
        # authors
        self.assertTrue(any(r.get("author") == "Christian" for r in recs))
        # patents
        nums = set(report["patents_cited"]["numbers"])
        self.assertIn("US5981795", nums)
        self.assertIn("US7128559", nums)
        # sha of copies matched expected; SHA256SUMS itself may be in the dir and must be skipped or fail?
        # ingest_dir reads every file — SHA256SUMS has no expected hash unless we only ingest *.txt
        # If the test failed because SHA256SUMS was ingested, we'll tighten ingest_dir.

    def test_sha256_mismatch_fails(self):
        with self.assertRaises(SystemExit):
            m.ingest_dir(FIXTURES, expected_sha256={"dump-a.txt": "0" * 64})

    def test_cli_writes_gitignored_shape(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            dumps = td / "dumps"
            dumps.mkdir()
            shutil.copy(FIXTURES / "dump-a.txt", dumps / "dump-a.txt")
            shutil.copy(FIXTURES / "dump-b.txt", dumps / "dump-b.txt")
            sums = td / "SHA256SUMS"
            sums.write_text((FIXTURES / "SHA256SUMS").read_text())
            out_r = td / "local-data" / "records.json"
            out_rep = td / "report.json"
            rc = m.main(
                [
                    "--dumps-dir",
                    str(dumps),
                    "--out-records",
                    str(out_r),
                    "--report",
                    str(out_rep),
                    "--expected-sha256",
                    str(sums),
                ]
            )
            self.assertEqual(rc, 0)
            recs = json.loads(out_r.read_text())["records"]
            report = json.loads(out_rep.read_text())
            self.assertTrue(recs)
            self.assertIn("secrets", report)
            self.assertNotIn("sk-abcdefghijklmnopqrstuvwxyz012345.forged", out_r.read_text())
            self.assertNotIn("sk-abcdefghijklmnopqrstuvwxyz012345.forged", out_rep.read_text())


if __name__ == "__main__":
    unittest.main()
