"""PULSE FSK data-over-audio: exact round trip, noise, CRC, real Opus pass, and expansion (never compression)."""

import os
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import glyph_audio as A  # noqa: E402
import glyphs as GL  # noqa: E402


class TestPulse(unittest.TestCase):
    def test_glyph_stream_round_trip(self):
        g = GL.parse("DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]")
        data = GL.pack(g)
        self.assertEqual(A.demodulate(A.modulate(data)), data)
        self.assertEqual(GL.unpack(A.demodulate(A.modulate(data))), GL.canonical(g))

    def test_random_bytes_and_empty(self):
        for d in (b"", os.urandom(1), bytes(range(256))):
            self.assertEqual(A.demodulate(A.modulate(d)), d)

    def test_noise(self):
        d = os.urandom(64)
        self.assertTrue(A.noise_trial(d, 0.0))

    def test_crc_catches_corruption(self):
        x = A.modulate(b"hello glyphs").astype(np.float64)
        start = A.SYM * 4 + A.SYM * (len(A.PREAMBLE) + 6)
        t = np.arange(A.SYM) / A.RATE
        x[start:start + A.SYM] = 0.5 * np.sin(2 * np.pi * A.TONES[3] * t) + 0.5 * np.sin(2 * np.pi * A.TONES[9] * t) * 1.2
        with self.assertRaises(A.PulseError):
            A.demodulate(x)

    def test_expands_not_compresses(self):
        d = os.urandom(50)
        self.assertGreater(len(A.modulate(d)) * 2, 100 * len(d))

    @unittest.skipUnless(A.ffmpeg_ok(), "ffmpeg/libopus not installed")
    def test_opus_24k_exact(self):
        d = os.urandom(80)
        r = A.opus_round_trip(d, 24)
        self.assertTrue(r["exact"], r)
        self.assertGreater(r["opus_bytes"], r["payload_bytes"])


if __name__ == "__main__":
    unittest.main()
