"""AXIOS // SONG :: case — start/end/return songs + wrap-safe drift vs a noise floor.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Offline. Uses the bundled US10144532B2 fixture run (real Google Patents capture, 2026-11-23).
"""

import contextlib
import copy
import hashlib
import io
import json
import shutil
import sys
import tempfile
import unittest
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import anchors  # noqa: E402
import axios  # noqa: E402
import resonance as R  # noqa: E402
import song  # noqa: E402

FIXTURE = HERE / "fixtures" / "runs" / "US10144532B2"


def _sha(p: Path) -> str:
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


class SongCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="tl-song-"))
        cls.doc = song.song_case("US10144532B2", FIXTURE, cls.tmp / "a")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_glyph_vocabulary_per_phase(self):
        import glyphs as GL
        for p in ("start", "end", "return"):
            for t in self.doc["songs"][p]["logoforms"]:
                self.assertEqual(GL.serialize(GL.parse(t)), t)  # every phase logoform is well-formed and canonical
        gd = self.doc["glyph_drift"]
        self.assertTrue(set(gd["start_to_end"]["new_radicals"]) <= set(self.doc["songs"]["end"]["radicals"]))
        self.assertIn("lapse".upper(), self.doc["songs"]["end"]["radicals"])
        self.assertIn("not proof", gd["note"])

    def test_artifacts_and_wav_format(self):
        out = self.tmp / "a"
        for n in ("start.wav", "end.wav", "return.wav", "arc.wav", "drift.json", "song.json", "start.png", "end.png", "return.png"):
            self.assertTrue((out / n).exists(), n)
        for n in ("start.wav", "end.wav", "return.wav", "arc.wav"):
            with wave.open(str(out / n), "rb") as w:
                self.assertEqual((w.getnchannels(), w.getsampwidth(), w.getframerate()), (1, 2, anchors.SAMPLE_RATE))
                self.assertGreater(w.getnframes(), anchors.SAMPLE_RATE)  # at least the 1.6 s chord
        # arc = start + end + return (+ two 0.6 s gaps)
        fr = {}
        for n in ("start", "end", "return", "arc"):
            with wave.open(str(out / f"{n}.wav"), "rb") as w:
                fr[n] = w.getnframes()
        self.assertEqual(fr["arc"], fr["start"] + fr["end"] + fr["return"] + 2 * int(anchors.SAMPLE_RATE * 0.6))
        drift = json.loads((out / "drift.json").read_text())
        for k in ("drift_score", "residue_score", "noise_floor", "unrelated_level", "start_to_end", "start_to_return", "residue", "metric"):
            self.assertIn(k, drift)
        self.assertIn("wrap-safe", drift["metric"])

    def test_phases_have_the_expected_scope(self):
        s = self.doc["songs"]
        self.assertEqual(s["start"]["counts"]["nodes"], 18)  # iteration-1 log of the real run
        self.assertEqual(s["end"]["counts"]["nodes"], 273)
        self.assertEqual(s["return"]["counts"]["nodes"], s["start"]["counts"]["nodes"])  # same scope as start
        self.assertGreaterEqual(s["return"]["counts"]["edges"], s["start"]["counts"]["edges"])
        self.assertIn("iteration 1", self.doc["seed_basis"])
        self.assertGreater(len(s["end"]["patterns"]), len(s["start"]["patterns"]))

    def test_deterministic(self):
        d2 = song.song_case("US10144532B2", FIXTURE, self.tmp / "b")
        for p in song.PHASES:
            self.assertEqual(self.doc["songs"][p]["wav_sha256"], d2["songs"][p]["wav_sha256"], p)
        self.assertEqual(_sha(self.tmp / "a" / "arc.wav"), _sha(self.tmp / "b" / "arc.wav"))
        for k in ("drift_score", "residue_score"):
            self.assertEqual(self.doc["drift"][k], d2["drift"][k])
        self.assertEqual(self.doc["drift"]["noise_floor"]["structural"], d2["drift"]["noise_floor"]["structural"])

    def test_drift_beats_noise_floor_and_stays_below_unrelated(self):
        d = self.doc["drift"]
        nf = d["noise_floor"]["structural"]
        self.assertGreater(nf, 0.0)
        self.assertGreater(d["drift_score"], nf, "seed → full recon must register as movement")
        self.assertTrue(d["start_to_end"]["verdict"].startswith("MOVED"))
        self.assertLess(d["drift_score"], d["unrelated_level"]["structural_q01"], "same case should not look structurally unrelated")
        self.assertGreater(d["start_to_end"]["margin"], 0)

    def test_residue_items_are_listed_and_explainable(self):
        r = self.doc["drift"]["residue"]
        start_edges = {song._edge_key(e) for e in json.loads((self.tmp / "a" / "states" / "start" / "graph.json").read_text())["edges"]}
        for e in r["edges_added_among_seed"]:
            self.assertNotIn((e["from"], e["to"], e["relation"]), start_edges)
        self.assertEqual(r["edges_missing_vs_start"], [])  # looking again never loses seed links
        v = self.doc["drift"]["start_to_return"]["verdict"]
        self.assertTrue(v.startswith(("SNAPPED_BACK", "RESIDUE")))
        if r["edges_added_among_seed"]:
            self.assertIn("check them", v)

    def test_identical_states_have_zero_drift(self):
        st = song.reconstruct_states(FIXTURE)
        a = song.vectors(song._elements(st["end"]))
        b = song.vectors(song._elements(copy.deepcopy(st["end"])))
        self.assertAlmostEqual(song.dist(a["structural"], b["structural"]), 0.0, places=12)
        self.assertAlmostEqual(song.dist(a["text"], b["text"]), 0.0, places=12)

    def test_bootstrap_floor_is_seeded_and_bounds_resamples(self):
        el = song._elements(song.reconstruct_states(FIXTURE)["end"])
        f1, f2 = song.bootstrap_floor(el, trials=60), song.bootstrap_floor(el, trials=60)
        self.assertEqual(f1, f2)
        self.assertGreater(f1["structural"], 0)
        # a fresh resample (different seed) mostly lands under the q99 floor
        rng = np.random.default_rng(999)
        base = song.vectors(el)["structural"]
        under = 0
        for _ in range(40):
            r = {k: ([v[i] for i in rng.integers(0, len(v), len(v))] if v else []) for k, v in el.items()}
            under += song.dist(base, song.vectors(r)["structural"]) <= f1["structural"] * 1.25
        self.assertGreaterEqual(under, 36)


class WrapSafe(unittest.TestCase):
    def test_phase_crossing_pi_does_not_jump(self):
        """Two series whose bin-5 coefficient sits just either side of the ±π cut: raw phase jumps ~2π,
        the wrap-safe drift metric moves ~0."""
        n = song.SERIES_LEN
        spec = np.zeros(n // 2 + 1, dtype=complex)
        spec[0] = 10
        spec[3] = 2 + 1j
        spec_a, spec_b = spec.copy(), spec.copy()
        spec_a[5] = complex(-1.0, +1e-7)
        spec_b[5] = complex(-1.0, -1e-7)
        a, b = np.fft.irfft(spec_a, n=n), np.fft.irfft(spec_b, n=n)
        sa, sb = R.spiral(a), R.spiral(b)
        self.assertGreater(abs(sa["phase"][5] - sb["phase"][5]), 6.0)  # raw angle jump across the cut
        self.assertLess(song.dist(R.wrap_safe(sa), R.wrap_safe(sb)), 1e-9)
        raw_a = np.concatenate([np.log1p(sa["magnitude"]), sa["phase"]])
        raw_b = np.concatenate([np.log1p(sb["magnitude"]), sb["phase"]])
        self.assertGreater(song.dist(raw_a, raw_b), 100 * song.dist(R.wrap_safe(sa), R.wrap_safe(sb)) + 1e-3)

    def test_song_uses_resonance_wrap_safe(self):
        el = song._elements(song.reconstruct_states(FIXTURE)["start"])
        v = song.vectors(el)
        np.testing.assert_allclose(v["structural"], R.wrap_safe(R.spiral(song.feature_series(el))))


class Stamps(unittest.TestCase):
    def test_explicit_start_then_end_stamp_across_runs(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            # session 2: a later run with extra findings (copy of the fixture + 12 new nodes/edges)
            later = td / "later"
            shutil.copytree(FIXTURE, later)
            g = json.loads((later / "graph.json").read_text())
            for i in range(12):
                g["nodes"].append({"id": f"company:test{i}", "type": "COMPANY", "name": f"Test Company {i}", "state": "HYPOTHESIS", "sources": []})
                g["edges"].append({"from": f"company:test{i}", "to": "patent:us10144532b2", "relation": "test_link", "evidence_class": "HYPOTHESIS"})
            (later / "graph.json").write_text(json.dumps(g))
            case = td / "case"
            d1 = song.song_case("US10144532B2", FIXTURE, case, phase="start")
            self.assertEqual(d1["songs"]["start"]["source"], "stamped")
            self.assertEqual(d1["songs"]["end"]["source"], "reconstructed")
            d2 = song.song_case("US10144532B2", later, case, phase="end")
            self.assertEqual(d2["songs"]["start"]["source"], "stamped")
            self.assertEqual(d2["songs"]["end"]["source"], "stamped")
            self.assertEqual(d2["songs"]["start"]["counts"]["nodes"], 273)
            self.assertEqual(d2["songs"]["end"]["counts"]["nodes"], 285)
            self.assertGreater(d2["drift"]["drift_score"], 0)
            self.assertTrue((case / "stamps" / "start.json").exists())
            self.assertEqual(json.loads((case / "drift.json").read_text())["sources"]["start"], "stamped")

    def test_bad_phase_and_missing_run(self):
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaises(ValueError):
                song.song_case("x", FIXTURE, Path(td), phase="middle")
            with self.assertRaises(ValueError):
                song.song_case("x", Path(td), Path(td) / "o")


class AxiosCommand(unittest.TestCase):
    def _run(self, argv):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = axios.main(argv)
        return rc, buf.getvalue()

    def test_song_in_command_set_and_kernel_syntax(self):
        self.assertIn("SONG", axios.COMMANDS)
        self.assertEqual(axios.parse_command(["AXIOS // SONG :: US10144532B2"])[:2], ("SONG", "US10144532B2"))

    def test_song_command_and_recon_artifact(self):
        with tempfile.TemporaryDirectory() as td:
            td = Path(td)
            rc, out = self._run(["AXIOS // SONG :: US10144532B2", "--from-run", str(FIXTURE), "--out", str(td / "song")])
            self.assertEqual(rc, 0)
            self.assertIn("DRIFT start→end", out)
            self.assertTrue((td / "song" / "song.md").exists() and (td / "song" / "drift.json").exists())
            rc, out = self._run(["OSINT_RECON", "US10144532B2", "--from-run", str(FIXTURE), "--out", str(td / "recon")])
            self.assertEqual(rc, 0)
            r = json.loads((td / "recon" / "axios_recon.json").read_text())
            sg = r["ARTIFACTS"]["song"]
            self.assertEqual(sg["status"], "ok")
            for k in ("start_wav", "end_wav", "return_wav", "arc_wav", "drift_json"):
                self.assertTrue(Path(sg[k]).exists(), k)
                self.assertTrue(str(Path(sg[k])).startswith(str(td / "recon" / "song")))
            self.assertIn("SONG: start/end/return", (td / "recon" / "axios_recon.md").read_text())
            rc, _ = self._run(["OSINT_RECON", "US10144532B2", "--from-run", str(FIXTURE), "--out", str(td / "recon2"), "--no-song"])
            self.assertNotIn("ARTIFACTS", json.loads((td / "recon2" / "axios_recon.json").read_text()))
            self.assertFalse((td / "recon2" / "song").exists())

    def test_song_needs_a_run(self):
        with tempfile.TemporaryDirectory() as td, self.assertRaises(SystemExit):
            self._run(["SONG", "US10144532B2", "--out", td])


if __name__ == "__main__":
    unittest.main()
