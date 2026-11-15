#!/usr/bin/env python3
"""
EchoPulse parity check: recompute the TypeScript pipeline's spectral peaks with
NumPy/SciPy (scipy.signal.welch, Hann, 50% overlap) on the same public fixtures.
Prints JSON; tests/echopulse-parity.test.ts compares against the committed
reference in tests/fixtures/echopulse/scipy_reference.json.

Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""
import json, sys, hashlib
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import welch

F = Path(sys.argv[1] if len(sys.argv) > 1 else "tests/fixtures/echopulse")

def peaks(freqs, p, n, sep_bins, skip_dc):
    idx = [k for k in range(1, len(p) - 1) if p[k] > p[k - 1] and p[k] >= p[k + 1] and not (skip_dc and freqs[k] < 1.5 * (freqs[1] - freqs[0]))]
    idx.sort(key=lambda k: -p[k])
    out = []
    for k in idx:
        if all(abs(k - c) >= sep_bins for c in out):
            out.append(k)
        if len(out) >= n:
            break
    res = []
    binhz = freqs[1] - freqs[0]
    for k in out:
        a, b, c = np.log(p[k - 1] + 1e-300), np.log(p[k] + 1e-300), np.log(p[k + 1] + 1e-300)
        d = a - 2 * b + c
        delta = 0.0 if d == 0 else 0.5 * (a - c) / d
        res.append(round(float(freqs[k] + delta * binhz), 2))
    return res

out = {"tool": f"numpy {np.__version__} / scipy " + __import__("scipy").__version__}
fs, x = wavfile.read(F / "dtmf9.wav")
x = x.astype(np.float64) / 32768.0
f, p = welch(x, fs=fs, window="hann", nperseg=8192, noverlap=4096, detrend="constant", scaling="spectrum", return_onesided=True)
out["dtmf9.wav"] = {"sha256": hashlib.sha256((F / "dtmf9.wav").read_bytes()).hexdigest(), "peaksHz": peaks(f, p, 2, max(1, round(30 / (fs / 8192))), True)}

meta = json.loads((F / "slim.sigmf-meta").read_text())
sr = meta["global"]["core:sample_rate"]; fc = meta["captures"][0]["core:frequency"]
raw = np.frombuffer((F / "slim.sigmf-data").read_bytes(), dtype="<i2").astype(np.float64) / 32768.0
iq = raw[0::2] + 1j * raw[1::2]
f, p = welch(iq, fs=sr, window="hann", nperseg=4096, noverlap=2048, detrend=False, scaling="spectrum", return_onesided=False)
order = np.argsort(f)
f, p = f[order] + fc, p[order]
out["slim.sigmf-data"] = {"sha256": hashlib.sha256((F / "slim.sigmf-data").read_bytes()).hexdigest(), "peaksHz": peaks(f, p, 3, max(1, round((sr / 200) / (sr / 4096))), False)}
print(json.dumps(out, indent=2))
