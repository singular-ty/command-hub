"""Cymatics experiment machinery: plate physics vs analytic, mapping rules, metrics, null tests, cymatic view."""

import math
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import glyph_cymatics as C  # noqa: E402
import glyphs as GL  # noqa: E402

PLATE = C.Plate()


class TestPhysics(unittest.TestCase):
    def test_eigenfrequencies_match_kirchhoff_analytic(self):
        D = C.E_YOUNG * C.H ** 3 / (12 * (1 - C.NU ** 2))
        f = lambda m, n: math.sqrt(D / (C.RHO * C.H)) * (math.pi / C.SIDE) ** 2 * (m * m + n * n) / (2 * math.pi)  # noqa: E731
        for got, want in zip(PLATE.freq[[0, 2, 3, 5]], (f(1, 0), f(1, 1), f(2, 0), f(2, 1))):
            self.assertAlmostEqual(got / want, 1.0, delta=0.01)

    def test_resonance_peaks(self):
        f1 = PLATE.freq[2]                         # (1,1) mode, non-zero at the centre? use bank energy at drive
        fr = np.array([f1 * 0.7, f1, f1 * 1.3])
        pc = PLATE.phi[PLATE.point(C.OFFCENTRE)]
        w = 2 * np.pi * fr[:, None]
        amp = np.abs((pc / (PLATE.omega ** 2 - w ** 2 + 1j * C.ZETA * PLATE.omega * w)) @ PLATE.phi.T).max(axis=1)
        self.assertGreater(amp[1], amp[0])
        self.assertGreater(amp[1], amp[2])

    def test_nodal_lines_of_single_mode(self):
        # driving exactly at a non-degenerate mode ((1,1), index 2) makes the figure ≈ that mode's nodal set
        i = 2
        self.assertGreater(min(PLATE.freq[i] - PLATE.freq[i - 1], PLATE.freq[i + 1] - PLATE.freq[i]), 1.0)
        E = PLATE.energy_bank(np.array([PLATE.freq[i]]), C.OFFCENTRE)[0]
        r = np.corrcoef(E, PLATE.phi[:, i] ** 2 / np.mean(PLATE.phi[:, i] ** 2))[0, 1]
        self.assertGreater(r, 0.9)


class TestMapping(unittest.TestCase):
    def test_m1_rules(self):
        self.assertAlmostEqual(C.F0_LINE * 4 ** (0 / 180), 220.0)
        s = C.strokes(GL._radical_only("CONTRA"))
        self.assertTrue(any(x["kind"] == "straight" for x in s))
        snd = C.m1_sound(GL._radical_only("CONTRA"))
        self.assertEqual(len(snd), len(s))
        self.assertAlmostEqual(sum(a for _, a in snd), 1.0, places=6)
        for f, _ in snd:
            self.assertTrue(110 <= f <= 880 or f % C.HARM == 0)

    def test_symmetric_snaps_to_harmonics(self):
        g = GL._radical_only("CONTRA")
        m = C.glyph_mask(g)
        sym = (m + m[:, ::-1] > 0).astype(float)
        self.assertTrue(C.symmetric(sym))
        for f, _ in C.m1_sound(g, sym):
            self.assertAlmostEqual(f % C.HARM, 0.0)

    def test_mask_deterministic(self):
        g = GL.parse("DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]")
        self.assertTrue(np.array_equal(C.glyph_mask(g), C.glyph_mask(g)))
        self.assertGreater(C.glyph_mask(g).mean(), 0.02)


class TestStatistics(unittest.TestCase):
    def test_permutation_detects_planted_signal_and_not_noise(self):
        rng = np.random.default_rng(0)
        R = rng.normal(0, 0.1, (60, 60))
        self.assertGreater(C.permutation_test(R, 2000)["p_one_sided"], 0.01)
        R2 = R + np.eye(60) * 0.2
        self.assertLess(C.permutation_test(R2, 2000)["p_one_sided"], 0.001)

    def test_stratified_null_removes_confound(self):
        rng = np.random.default_rng(1)
        k = np.repeat(np.arange(6), 10)
        R = rng.normal(0, 0.02, (60, 60)) + (k[:, None] == k[None, :]) * 0.2   # same-stratum boost only
        self.assertLess(C.permutation_test(R, 2000)["p_one_sided"], 0.001)
        self.assertGreater(C.stratified_test(R, list(k), 2000)["p_one_sided"], 0.01)

    def test_spearman_and_roughness(self):
        self.assertGreater(C.spearman_perm(list(range(30)), list(range(30)), 1000)["rho"], 0.99)
        self.assertGreater(C.roughness([440, 460]), C.roughness([440, 880]))
        self.assertEqual(C.roughness([440]), 0.0)

    def test_metrics(self):
        a = np.zeros((10, 10)); a[2:5, 2:5] = 1
        self.assertEqual(C.iou(a, a), 1.0)
        self.assertLess(float(np.abs(C.hu(a) - C.hu(np.roll(a, 3, axis=1))).sum()), 1e-6)


class TestView(unittest.TestCase):
    def test_m2_improves_and_view_files(self):
        g = GL._radical_only("CONTRA")
        X = C.Experiment([g], ["CONTRA"], C.CENTRE, PLATE)
        tones, r = X.m2_search(0, 3)
        self.assertGreaterEqual(r, float(X.bank_r()[0].max()) - 1e-9)
        self.assertGreater(r, 0.2)
        with tempfile.TemporaryDirectory() as td:
            v = C.cymatic_view(g, Path(td), "contra", PLATE)
            self.assertEqual(v["tones_hz"], [round(f, 1) for f in tones])
            self.assertTrue(Path(v["png"]).exists() and Path(v["wav"]).exists())
            self.assertIn("UNVERIFIED", v["label"])


if __name__ == "__main__":
    unittest.main()
