#!/usr/bin/env python3
"""Cymatics experiment — does a glyph's shape and its sound line up through real plate physics? (CYMATICS_EXPERIMENT.md)

Credit: Christian Wilford (s3v3n) — USER-ORIGINATED question (t967u: "test shape–sound resonance before calling it dead").
CO-DESIGNED + IMPLEMENTED by Grok Bot. The data decides; the mapping and metrics below were fixed BEFORE the first run.

Physics (real, numerical):
  * Plate: 0.24 m square steel plate, 1 mm (E = 200 GPa, ν = 0.3, ρ = 7850 kg/m³), 48×48 finite-difference grid.
    Modes = eigenvectors of the discrete Laplacian with free (Neumann) edges; Kirchhoff dispersion ω = √(D/ρh)·λ.
    (Exact for the eigenvalue/eigenvector relation of the biharmonic L²; the true free-plate boundary terms are
    approximated — stated in the doc.)
  * Driven, damped steady state from a point drive (centre-mounted, like a Chladni vibrator; off-centre drive as a
    sensitivity check): u_p(x) = Σ_i φ_i(x) φ_i(c) / (ω_i² − ω_p² + i ζ ω_i ω_p), ζ = 0.02. Time-averaged energy
    E(x) = Σ_p a_p² |u_p(x)|². Sand collects where E is smallest → sand density D = −log E.

Mapping M1 — glyph → sound (pre-registered, from stroke geometry; follows the owner's suggestion):
  * one partial per drawn stroke (stroke count → number of partials), amplitude ∝ stroke length;
  * straight strokes: orientation θ∈[0°,180°) → f = 220 Hz · 4^(θ/180)  (stroke angle → frequency, 220–880 Hz);
  * round strokes (ellipse, arc, wave): f = 110 Hz · (1 + r) with r the radius fraction (110–220 Hz; bouba = low);
  * symmetry → harmonicity: if the glyph is mirror-symmetric (IoU with its mirror ≥ 0.8) every partial snaps to the
    nearest harmonic of 55 Hz.
Mapping M2 — the physics ceiling ("inverse cymatics"): for each glyph, greedily choose up to 3 tones from a 50–4000 Hz
bank that make the plate draw a figure most like the glyph. No sound mapping can beat this on this plate.

Metrics (pre-registered): primary = Pearson r between the blurred glyph mask and the sand-density map; secondary =
IoU at matched area (sand mask = lowest-E pixels, same ink fraction as the glyph) and log-Hu-moment distance.
Null: permutation test — glyph i scored against the figure of glyph j's sound (10 000 random permutations).
Reverse (bouba/kiki): Spearman ρ between glyph angularity and the M2 sound's spectral centroid / roughness, vs a
permutation null. M1 is NOT used for the reverse test because it builds bouba/kiki in by construction (circular).
"""

from __future__ import annotations

import hashlib
import io
import json
import math
from pathlib import Path
from typing import Optional

import numpy as np

import glyphs as GL

N = 48
SIDE = 0.24
E_YOUNG, NU, RHO, H = 200e9, 0.3, 7850.0, 1e-3
ZETA = 0.02
F0_LINE, F0_ROUND, HARM = 220.0, 110.0, 55.0
BANK = np.geomspace(50, 4000, 600)
CENTRE = (0.5, 0.5)
OFFCENTRE = (0.31, 0.42)


# ------------------------------------------------------------------ plate
class Plate:
    def __init__(self, n: int = N, n_modes: int = 400):
        h = SIDE / n                                  # cell-centred grid: Neumann edges sit on cell faces
        I = np.eye(n)
        d = -2 * np.eye(n) + np.eye(n, k=1) + np.eye(n, k=-1)
        d[0, 0] = d[-1, -1] = -1                      # Neumann (free) edges
        lap = (np.kron(d, I) + np.kron(I, d)) / h ** 2
        w, v = np.linalg.eigh(-lap)
        w, v = w[1:n_modes + 1], v[:, 1:n_modes + 1]  # drop the rigid constant mode
        D = E_YOUNG * H ** 3 / (12 * (1 - NU ** 2))
        self.omega = math.sqrt(D / (RHO * H)) * w     # Kirchhoff: ω = √(D/ρh)·k²
        self.freq = self.omega / (2 * math.pi)
        self.phi = v
        self.n = n

    def point(self, xy) -> int:
        i, j = (min(self.n - 1, int(c * self.n)) for c in xy)
        return j * self.n + i

    def energy_bank(self, freqs: np.ndarray, drive=CENTRE) -> np.ndarray:
        """|u|² for a unit drive at each frequency → (len(freqs), n*n)."""
        pc = self.phi[self.point(drive)]
        wp = 2 * math.pi * freqs[:, None]
        wi = self.omega[None, :]
        resp = pc[None, :] / (wi ** 2 - wp ** 2 + 1j * ZETA * wi * wp)
        u = resp @ self.phi.T
        e = np.abs(u) ** 2
        return e / e.mean(axis=1, keepdims=True)


# ------------------------------------------------------------------ glyph → mask, strokes
def glyph_mask(g, n: int = N) -> np.ndarray:
    from PIL import Image
    buf = io.BytesIO()
    tmp = Path("/tmp") / f"cym_{hashlib.sha1(repr(g).encode()).hexdigest()[:12]}.png"
    GL.to_png(g, tmp, size=n * 4)
    im = np.asarray(Image.open(tmp).convert("L"), dtype=float)
    tmp.unlink(missing_ok=True)
    del buf
    im = im.reshape(n, 4, n, 4).mean(axis=(1, 3))
    return (im > 30).astype(float)


def strokes(g) -> list[dict]:
    out = []
    for op in GL.layout(g):
        k = op[0]
        if k == "line":
            x1, y1, x2, y2 = op[1:5]
            out.append({"kind": "straight", "theta": math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180, "len": math.dist((x1, y1), (x2, y2))})
        elif k == "poly":
            pts = op[1]
            segs = list(zip(pts, pts[1:]))
            L = sum(math.dist(a, b) for a, b in segs)
            if len(pts) > 8:                          # sampled curve (REL wave)
                out.append({"kind": "round", "r": 0.25, "len": L})
            else:                                     # axial (doubled-angle) length-weighted mean orientation
                c = sum(math.dist(a, b) * math.cos(2 * math.atan2(b[1] - a[1], b[0] - a[0])) for a, b in segs)
                s = sum(math.dist(a, b) * math.sin(2 * math.atan2(b[1] - a[1], b[0] - a[0])) for a, b in segs)
                out.append({"kind": "straight", "theta": math.degrees(math.atan2(s, c) / 2) % 180, "len": L})
        elif k in ("ellipse", "arc"):
            rx, ry = op[3], op[4]
            r = min(1.0, (rx + ry) / 2 / 50.0)
            span = 2 * math.pi if k == "ellipse" else math.radians(abs(op[6] - op[5]))
            out.append({"kind": "round", "r": r, "len": max(1e-3, span * (rx + ry) / 2)})
    return out


def symmetric(mask: np.ndarray) -> bool:
    m = mask[:, ::-1]
    inter, uni = (mask * m).sum(), np.maximum(mask, m).sum()
    return bool(uni and inter / uni >= 0.8)


def m1_sound(g, mask: Optional[np.ndarray] = None) -> list[tuple[float, float]]:
    mask = glyph_mask(g) if mask is None else mask
    sym = symmetric(mask)
    parts = []
    for s in strokes(g):
        f = F0_LINE * 4 ** (s["theta"] / 180) if s["kind"] == "straight" else F0_ROUND * (1 + s["r"])
        if sym:
            f = HARM * max(1, round(f / HARM))
        parts.append((f, s["len"]))
    tot = sum(a for _, a in parts) or 1.0
    return [(f, a / tot) for f, a in parts]


# ------------------------------------------------------------------ figures and similarity
def _blur(x: np.ndarray, sigma: float = 1.5) -> np.ndarray:
    r = int(3 * sigma)
    k = np.exp(-np.arange(-r, r + 1) ** 2 / (2 * sigma ** 2))
    k /= k.sum()
    x = np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode="edge"), k, "valid"), 0, x)
    return np.apply_along_axis(lambda v: np.convolve(np.pad(v, r, mode="edge"), k, "valid"), 1, x)


def sand(E: np.ndarray, n: int = N) -> np.ndarray:
    return -np.log(E.reshape(n, n) + 1e-9)


def _z(v: np.ndarray) -> np.ndarray:
    v = v.ravel().astype(float)
    s = v.std()
    return (v - v.mean()) / s if s > 0 else v * 0


def hu(mask: np.ndarray) -> np.ndarray:
    y, x = np.mgrid[:mask.shape[0], :mask.shape[1]].astype(float)
    m00 = mask.sum() or 1.0
    xc, yc = (x * mask).sum() / m00, (y * mask).sum() / m00

    def eta(p, q):
        return ((x - xc) ** p * (y - yc) ** q * mask).sum() / m00 ** (1 + (p + q) / 2)
    n20, n02, n11, n30, n03, n21, n12 = eta(2, 0), eta(0, 2), eta(1, 1), eta(3, 0), eta(0, 3), eta(2, 1), eta(1, 2)
    h = [n20 + n02, (n20 - n02) ** 2 + 4 * n11 ** 2, (n30 - 3 * n12) ** 2 + (3 * n21 - n03) ** 2, (n30 + n12) ** 2 + (n21 + n03) ** 2,
         (n30 - 3 * n12) * (n30 + n12) * ((n30 + n12) ** 2 - 3 * (n21 + n03) ** 2) + (3 * n21 - n03) * (n21 + n03) * (3 * (n30 + n12) ** 2 - (n21 + n03) ** 2),
         (n20 - n02) * ((n30 + n12) ** 2 - (n21 + n03) ** 2) + 4 * n11 * (n30 + n12) * (n21 + n03),
         (3 * n21 - n03) * (n30 + n12) * ((n30 + n12) ** 2 - 3 * (n21 + n03) ** 2) - (n30 - 3 * n12) * (n21 + n03) * (3 * (n30 + n12) ** 2 - (n21 + n03) ** 2)]
    h = np.array(h)
    return -np.sign(h) * np.log10(np.abs(h) + 1e-30)


def sand_mask(E: np.ndarray, frac: float, n: int = N) -> np.ndarray:
    e = E.reshape(n, n)
    return (e <= np.quantile(e, frac)).astype(float)


def iou(a: np.ndarray, b: np.ndarray) -> float:
    u = np.maximum(a, b).sum()
    return float((a * b).sum() / u) if u else 0.0


class Experiment:
    def __init__(self, glyphs: list, names: list[str], drive=CENTRE, plate: Optional[Plate] = None):
        self.plate = plate or Plate()
        self.glyphs, self.names = glyphs, names
        self.bankE = self.plate.energy_bank(BANK, drive)
        self.masks = [glyph_mask(g) for g in glyphs]
        self.gz = np.stack([_z(_blur(m)) for m in self.masks])                  # (G, n²)

    def figure_E(self, sound: list[tuple[float, float]]) -> np.ndarray:
        idx = [int(np.argmin(np.abs(np.log(BANK / f)))) for f, _ in sound]
        return sum(a ** 2 * self.bankE[i] for (f, a), i in zip(sound, idx)) / max(1e-12, sum(a ** 2 for _, a in sound))

    def sim_matrix(self, figs: list[np.ndarray]) -> np.ndarray:
        """R[i, j] = Pearson r(glyph i, sand of sound j)."""
        sz = np.stack([_z(_blur(sand(E))) for E in figs])
        return self.gz @ sz.T / self.gz.shape[1]

    def bank_r(self) -> np.ndarray:
        """(G, len(BANK)) Pearson r of each glyph with each single-tone figure (vectorised first greedy step)."""
        if getattr(self, "_bank_r", None) is None:
            sz = np.stack([_z(_blur(sand(E))) for E in self.bankE])
            self._bank_r = self.gz @ sz.T / self.gz.shape[1]
        return self._bank_r

    def m2_search(self, i: int, k: int = 3) -> tuple[list[float], float]:
        g = self.gz[i]
        b0 = int(np.argmax(self.bank_r()[i]))
        Ez = self.bankE[b0]
        chosen: list[int] = [b0]
        best_r = float(self.bank_r()[i, b0])
        for _ in range(k - 1):
            cand_r, cand = -2.0, None
            for b in range(len(BANK)):
                if b in chosen:
                    continue
                E = self.bankE[b] if Ez is None else Ez + self.bankE[b]
                r = float(g @ _z(_blur(sand(E))) / g.size)
                if r > cand_r:
                    cand_r, cand = r, b
            if cand_r <= best_r + 1e-3:
                break
            chosen.append(cand)
            best_r = cand_r
            Ez = self.bankE[cand] if Ez is None else Ez + self.bankE[cand]
        return [float(BANK[b]) for b in chosen], best_r


def permutation_test(R: np.ndarray, trials: int = 10000, seed: int = 7) -> dict:
    rng = np.random.default_rng(seed)
    n = R.shape[0]
    obs = float(np.mean(np.diag(R)))
    null = np.array([R[np.arange(n), rng.permutation(n)].mean() for _ in range(trials)])
    return {"observed_mean_r": round(obs, 4), "null_mean": round(float(null.mean()), 4), "null_sd": round(float(null.std()), 4),
            "null_q99": round(float(np.quantile(null, 0.99)), 4), "z": round(float((obs - null.mean()) / (null.std() or 1)), 2),
            "p_one_sided": float((np.sum(null >= obs) + 1) / (trials + 1)),
            "own_beats_others_rate": round(float(np.mean([R[i, i] > np.median(np.delete(R[i], i)) for i in range(n)])), 3)}


def stratified_test(R: np.ndarray, keys: list, trials: int = 5000, seed: int = 1) -> dict:
    """Permutation null that only swaps sounds between glyphs sharing a confound stratum (stroke count, frame, ink)."""
    rng = np.random.default_rng(seed)
    n = R.shape[0]
    obs = float(np.mean(np.diag(R)))
    groups: dict = {}
    for i, k in enumerate(keys):
        groups.setdefault(k, []).append(i)
    null = []
    for _ in range(trials):
        p = np.arange(n)
        for idx in groups.values():
            idx = np.array(idx)
            p[idx] = rng.permutation(idx)
        null.append(R[np.arange(n), p].mean())
    null = np.array(null)
    return {"observed_mean_r": round(obs, 4), "null_mean": round(float(null.mean()), 4), "null_sd": round(float(null.std()), 5),
            "z": round(float((obs - null.mean()) / (null.std() or 1)), 2), "p_one_sided": float((np.sum(null >= obs) + 1) / (trials + 1))}


def _rank(x):
    return np.argsort(np.argsort(x)).astype(float)


def spearman_perm(a, b, trials: int = 10000, seed: int = 11) -> dict:
    a, b = _rank(np.asarray(a)), _rank(np.asarray(b))
    rho = float(np.corrcoef(a, b)[0, 1])
    rng = np.random.default_rng(seed)
    null = np.array([np.corrcoef(a, rng.permutation(b))[0, 1] for _ in range(trials)])
    return {"rho": round(rho, 4), "null_sd": round(float(null.std()), 4), "p_two_sided": float((np.sum(np.abs(null) >= abs(rho)) + 1) / (trials + 1))}


def roughness(freqs: list[float]) -> float:
    """Plomp–Levelt / Sethares sensory dissonance of pure-tone pairs (equal amplitude)."""
    d = 0.0
    for i in range(len(freqs)):
        for j in range(i + 1, len(freqs)):
            f1, f2 = sorted((freqs[i], freqs[j]))
            s = 0.24 / (0.021 * f1 + 19)
            d += math.exp(-3.5 * s * (f2 - f1)) - math.exp(-5.75 * s * (f2 - f1))
    return d


def angularity_of(g) -> float:
    st = strokes(g)
    return sum(s["kind"] == "straight" for s in st) / len(st) if st else 0.5


def chord_wav(freqs: list[float], path: Path, seconds: float = 2.0, rate: int = 16000) -> Path:
    import glyph_audio as A
    t = np.arange(int(seconds * rate)) / rate
    x = sum(np.sin(2 * np.pi * f * t) for f in freqs) / max(1, len(freqs))
    env = np.minimum(1, np.minimum(t / 0.05, (seconds - t) / 0.2))
    return A.write_wav(path, 0.6 * x * env, rate)


def cymatic_view(g, out: Optional[Path] = None, name: str = "glyph", plate: Optional[Plate] = None, k: int = 3) -> dict:
    """BUILT: the 'cymatic view' of a glyph = the ≤k-tone chord whose Chladni figure (this plate, centre drive) best
    resembles the glyph (inverse cymatics), with its figure PNG and chord WAV. A rendering, not an inherent property:
    the experiment found no evidence that a glyph's own stroke-derived sound draws it (CYMATICS_EXPERIMENT.md)."""
    X = Experiment([g], [name], CENTRE, plate)
    tones, r = X.m2_search(0, k)
    E = sum(X.bankE[int(np.argmin(np.abs(BANK - f)))] for f in tones)
    res = {"glyph": GL.serialize(g) if not isinstance(g, GL._RadicalOnly) else g.rid, "tones_hz": [round(f, 1) for f in tones],
           "pearson_r": round(r, 4), "label": "BUILT (rendering; physical claim UNVERIFIED)"}
    if out:
        from PIL import Image
        out = Path(out)
        out.mkdir(parents=True, exist_ok=True)
        a = _blur(sand(E), 0.7)
        a = (a - a.min()) / (np.ptp(a) or 1)
        Image.fromarray((a * 255).astype(np.uint8)).resize((384, 384), Image.BICUBIC).save(out / f"{name}_cymatic.png")
        chord_wav(tones, out / f"{name}_chord.wav")
        res["png"], res["wav"] = str(out / f"{name}_cymatic.png"), str(out / f"{name}_chord.wav")
    return res


def radical_set_glyphs() -> tuple[list, list[str]]:
    gl, names = [], []
    for rid, r in GL.RADICALS.items():
        gl.append(GL.Logo((), (), (), rid) if r.family == "STATE" else GL._radical_only(rid))
        names.append(rid)
    return gl, names


def radical_angularity(rid: str) -> float:
    import glyph_private as GP
    return GP.angularity(rid)


def run(out: Optional[Path] = None, trials: int = 10000, lexicon: bool = True, replicate_n: int = 240) -> dict:
    plate = Plate()
    res: dict = {"plate": {"side_m": SIDE, "thickness_m": H, "material": "steel E=200GPa nu=0.3 rho=7850", "grid": N,
                           "modes": int(len(plate.freq)), "f_lowest_hz": round(float(plate.freq[0]), 2),
                           "f_highest_hz": round(float(plate.freq[-1]), 1), "damping_zeta": ZETA},
                 "preregistered": {"primary": "Pearson r (blurred glyph mask vs sand density)", "null": f"{trials} permutations",
                                   "alpha": 0.01, "direction": "one-sided (own sound > other sounds)"}}
    gl, names = radical_set_glyphs()
    X = Experiment(gl, names, CENTRE, plate)
    snd = [m1_sound(g, m) for g, m in zip(gl, X.masks)]
    figs = [X.figure_E(s) for s in snd]
    R = X.sim_matrix(figs)
    rng = np.random.default_rng(3)
    perm = rng.permutation(len(gl))
    iou_own = [iou(X.masks[i], sand_mask(figs[i], X.masks[i].mean())) for i in range(len(gl))]
    iou_null = [iou(X.masks[i], sand_mask(figs[perm[i]], X.masks[i].mean())) for i in range(len(gl))]
    hu_own = [float(np.abs(hu(X.masks[i]) - hu(sand_mask(figs[i], X.masks[i].mean()))).sum()) for i in range(len(gl))]
    hu_null = [float(np.abs(hu(X.masks[i]) - hu(sand_mask(figs[perm[i]], X.masks[i].mean()))).sum()) for i in range(len(gl))]
    XO = Experiment(gl, names, OFFCENTRE, plate)
    RO = XO.sim_matrix([XO.figure_E(s) for s in snd])
    res["M1_radicals"] = {"n": len(gl), "centre_drive": permutation_test(R, trials),
                          "offcentre_drive": permutation_test(RO, trials),
                          "iou_own_mean": round(float(np.mean(iou_own)), 4), "iou_shuffled_mean": round(float(np.mean(iou_null)), 4),
                          "hu_dist_own_mean": round(float(np.mean(hu_own)), 3), "hu_dist_shuffled_mean": round(float(np.mean(hu_null)), 3)}
    m2 = [X.m2_search(i, 3) for i in range(len(gl))]
    R2 = X.sim_matrix([sum(X.bankE[int(np.argmin(np.abs(BANK - f)))] for f in fs) for fs, _ in m2])
    best1 = X.bank_r().max(axis=1)
    ang = [radical_angularity(r) for r in names]
    cen = [float(np.mean(np.log2(fs))) for fs, _ in m2]
    rough = [roughness(fs) for fs, _ in m2]
    res["M2_ceiling_radicals"] = {"best_r_mean_k3": round(float(np.mean([r for _, r in m2])), 4),
                                  "best_r_mean_k1": round(float(best1.mean()), 4),
                                  "best_r_max": round(float(max(r for _, r in m2)), 4),
                                  "specificity": permutation_test(R2, trials)}
    res["reverse_bouba_kiki_radicals"] = {
        "angularity_vs_log2_centroid": spearman_perm(ang, cen, trials),
        "angularity_vs_roughness": spearman_perm(ang, rough, trials),
        "angularity_vs_best_single_tone": spearman_perm(ang, [float(np.log2(BANK[int(np.argmax(X.bank_r()[i]))])) for i in range(len(gl))], trials),
        "angularity_vs_min_log2_tone_spacing": spearman_perm(ang, [float(np.min(np.diff(np.sort(np.log2(fs))))) if len(fs) > 1 else 0.0 for fs, _ in m2], trials),
        "angularity_vs_n_tones": spearman_perm(ang, [len(fs) for fs, _ in m2], trials),
        "note": "M2 sounds come from plate physics + the image only (not from the bouba/kiki-flavoured M1). "
                "Roughness was not the pre-registered primary; it is EXPLORATORY until the lexicon replication below."}
    res["radicals"] = [{"radical": n, "angularity": a, "m1_partials_hz": [round(f, 1) for f, _ in s], "m1_r_own": round(float(R[i, i]), 4),
                        "m2_tones_hz": [round(f, 1) for f in m2[i][0]], "m2_r": round(m2[i][1], 4)}
                       for i, (n, a, s) in enumerate(zip(names, ang, snd))]
    if lexicon:
        lex = [GL.parse(e["text"]) for e in GL.generate_lexicon()]
        XL = Experiment(lex, [GL.serialize(g) for g in lex], CENTRE, plate)
        sl = [m1_sound(g, m) for g, m in zip(lex, XL.masks)]
        RL = XL.sim_matrix([XL.figure_E(s) for s in sl])
        bl = XL.bank_r()
        ns = [len(x) for x in sl]
        ink = np.array([m.mean() for m in XL.masks])
        inkq = list(np.digitize(ink, np.quantile(ink, [.2, .4, .6, .8])))
        res["M1_lexicon"] = {"n": len(lex), "centre_drive": permutation_test(RL, trials),
                             "confound_controls": {"within_stroke_count": stratified_test(RL, ns),
                                                   "within_stroke_count_and_frame": stratified_test(RL, list(zip(ns, [g.frame for g in lex]))),
                                                   "within_stroke_count_and_ink_quintile": stratified_test(RL, list(zip(ns, inkq)))}}
        # pre-registered replication (fixed after the radical run, before looking): angular → rougher best-fit chord
        rng2 = np.random.default_rng(2026)
        sub = sorted(rng2.choice(len(lex), size=min(replicate_n, len(lex)), replace=False).tolist())
        m2l = [XL.m2_search(i, 3) for i in sub]
        angl = [angularity_of(lex[i]) for i in sub]
        rep = spearman_perm(angl, [roughness(fs) for fs, _ in m2l], trials)
        rep["p_one_sided_positive"] = rep["p_two_sided"] / 2 if rep["rho"] > 0 else 1 - rep["p_two_sided"] / 2
        res["replication_lexicon_bouba_kiki_roughness"] = {
            "n": len(sub), "seed": 2026, "hypothesis": "rho(angularity, roughness of best-fit 3-tone chord) > 0, alpha 0.01",
            "result": rep, "angularity_vs_log2_centroid": spearman_perm(angl, [float(np.mean(np.log2(fs))) for fs, _ in m2l], trials),
            "best_r_mean_k3": round(float(np.mean([r for _, r in m2l])), 4)}
        res["reverse_bouba_kiki_lexicon_k1"] = {
            "angularity_vs_best_single_tone": spearman_perm([angularity_of(g) for g in lex],
                                                            [float(np.log2(BANK[int(np.argmax(bl[i]))])) for i in range(len(lex))], trials),
            "best_r_mean_k1": round(float(bl.max(axis=1).mean()), 4)}
    if out:
        out = Path(out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "cymatics_correlations.json").write_text(json.dumps(res, indent=2))
        contact_sheet(X, names, snd, m2, out / "cymatics_contact_sheet.png")
        views = []
        for nm, txt in (("contra", None), ("documented_lapse", "DOCUMENTED[CONTRA+LAPSE/PATENT^OPEN]"),
                        ("section_glyph", "[CUE/SECTION^CARTOUCHE,PRIVATE,SUBST]")):
            g = GL._radical_only("CONTRA") if txt is None else GL.parse(txt)
            views.append(cymatic_view(g, out / "views", nm, plate))
        res["cymatic_views"] = views
        (out / "cymatics_correlations.json").write_text(json.dumps(res, indent=2))
    return res


def contact_sheet(X: Experiment, names, snd, m2, path: Path, pick: int = 24) -> Path:
    from PIL import Image, ImageDraw, ImageFont
    cell = 132
    idx = list(range(0, len(names), max(1, len(names) // pick)))[:pick]
    cols = 2
    rows = math.ceil(len(idx) / cols)
    W, Hh = cols * (3 * cell + 250), 80 + rows * (cell + 26)
    img = Image.new("RGB", (W, Hh), (8, 10, 16))
    dr = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 14)
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 11)
    except OSError:
        font = small = ImageFont.load_default()
    dr.text((16, 14), "Cymatics experiment — glyph | sand figure of its M1 sound (strokes→partials) | best-fit figure (M2 ceiling)",
            fill=(230, 232, 240), font=font)
    dr.text((16, 38), "0.24 m steel plate, centre drive, numerical eigenmodes. Bright = where sand collects. r = Pearson vs glyph.",
            fill=(140, 150, 170), font=small)

    def tile(a: np.ndarray, color) -> "Image.Image":
        a = (a - a.min()) / (np.ptp(a) or 1)
        rgb = np.stack([a * c for c in color], -1).astype(np.uint8)
        return Image.fromarray(rgb).resize((cell - 8, cell - 8), Image.NEAREST)
    for k, i in enumerate(idx):
        x0 = (k % cols) * (3 * cell + 250) + 16
        y0 = 70 + (k // cols) * (cell + 26)
        img.paste(tile(X.masks[i], (255, 215, 130)), (x0, y0))
        Em1 = X.figure_E(snd[i])
        img.paste(tile(_blur(sand(Em1), 0.7), (130, 200, 255)), (x0 + cell, y0))
        Em2 = sum(X.bankE[int(np.argmin(np.abs(BANK - f)))] for f in m2[i][0])
        img.paste(tile(_blur(sand(Em2), 0.7), (150, 240, 170)), (x0 + 2 * cell, y0))
        r1 = float(X.gz[i] @ _z(_blur(sand(Em1))) / X.gz.shape[1])
        dr.text((x0 + 3 * cell, y0 + 8), names[i], fill=(255, 210, 122), font=font)
        dr.text((x0 + 3 * cell, y0 + 32), f"M1 r={r1:+.3f}", fill=(130, 200, 255), font=small)
        dr.text((x0 + 3 * cell, y0 + 48), "  " + ",".join(f"{f:.0f}" for f, _ in snd[i][:4]) + " Hz", fill=(150, 160, 180), font=small)
        dr.text((x0 + 3 * cell, y0 + 68), f"M2 r={m2[i][1]:+.3f}", fill=(150, 240, 170), font=small)
        dr.text((x0 + 3 * cell, y0 + 84), "  " + ",".join(f"{f:.0f}" for f in m2[i][0]) + " Hz", fill=(150, 160, 180), font=small)
    img.save(path)
    return path


if __name__ == "__main__":
    import sys
    dest = Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/deliverables/truth-lens/cymatics")
    r = run(dest)
    print(json.dumps({k: v for k, v in r.items() if k != "radicals"}, indent=2))
