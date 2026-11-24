#!/usr/bin/env python3
"""Deterministic text anchors: FFT spectrum features, epicycle glyph, chord WAV, drift.

An anchor is a snapshot of notes/results at a moment. Features come from a
character+word frequency series and its FFT (always). If a local embedding
model is reachable it is recorded as an extra vector, never invented.

Usage:
  python3 anchors.py snapshot --id BEFORE --text-file persona.txt --out DIR --note "..."
  python3 anchors.py stitch --dir DIR
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

# Fixed geometry so the same text always yields the same vector / glyph / tone.
CHAR_BINS = 128
WORD_BINS = 128
VECTOR_SIZE = CHAR_BINS + WORD_BINS  # 256, then we use rFFT
SAMPLE_RATE = 22050
WAV_SECONDS = 1.6
GLYPH_PX = 640
EPICYCLES = 12


def _normalize(text: str) -> str:
    return " ".join((text or "").replace("\x00", " ").split()).lower()


def _char_series(text: str) -> np.ndarray:
    arr = np.zeros(CHAR_BINS, dtype=np.float64)
    if not text:
        return arr
    for ch in text:
        arr[ord(ch) % CHAR_BINS] += 1.0
    s = arr.sum()
    if s:
        arr /= s
    return arr


def _word_series(text: str) -> np.ndarray:
    arr = np.zeros(WORD_BINS, dtype=np.float64)
    words = [w.strip(".,;:!?\"'()[]{}") for w in text.split()]
    words = [w for w in words if w]
    if not words:
        return arr
    for w in words:
        # FNV-1a 32-bit, deterministic across runs
        h = 2166136261
        for b in w.encode("utf-8"):
            h ^= b
            h = (h * 16777619) & 0xFFFFFFFF
        arr[h % WORD_BINS] += 1.0
    s = arr.sum()
    if s:
        arr /= s
    return arr


def feature_vector(text: str) -> dict:
    """Return the time-series, FFT magnitudes/phases, and a packed feature vector."""
    norm = _normalize(text)
    series = np.concatenate([_char_series(norm), _word_series(norm)])
    spec = np.fft.rfft(series)
    mag = np.abs(spec)
    phase = np.angle(spec)
    # Packed features used for drift: log-magnitude of all bins + a few phases.
    packed = np.concatenate([np.log1p(mag), phase[:16]])
    # Unit-normalize packed for cosine/euclidean stability.
    n = np.linalg.norm(packed)
    unit = packed / n if n else packed
    return {
        "n_chars": len(norm),
        "n_words": len(norm.split()),
        "series": series.tolist(),
        "fft_magnitude": mag.tolist(),
        "fft_phase": phase.tolist(),
        "packed": packed.tolist(),
        "unit": unit.tolist(),
    }


def wrap_safe_unit(text: str) -> list[float]:
    """Drift vector without the +/-pi phase-wrap jump: log-magnitudes + (cos, sin) of the first 16 phases.

    The legacy `unit` vector packs raw phase angles; a phase that crosses +/-pi between two
    near-identical texts moves the vector by ~2*pi in one coordinate, so legacy FFT cosine jumps
    in steps (~0.26 per wrapped bin). Journey-2 analysis found this; legacy `unit` is kept unchanged
    so old manifests stay comparable.
    """
    f = feature_vector(text)
    mag = np.log1p(np.array(f["fft_magnitude"], dtype=np.float64))
    ph = np.array(f["fft_phase"][:16], dtype=np.float64)
    v = np.concatenate([mag, np.cos(ph), np.sin(ph)])
    n = np.linalg.norm(v)
    return (v / n if n else v).tolist()


def try_embedding(text: str, url: str = "http://127.0.0.1:11434", model: str = "nomic-embed-text") -> dict | None:
    """Optional local embedding. Returns None if the model is not reachable — never invented."""
    try:
        import urllib.request
        body = json.dumps({"model": model, "prompt": text[:8000]}).encode()
        req = urllib.request.Request(
            url.rstrip("/") + "/api/embeddings",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode())
        vec = data.get("embedding")
        if not isinstance(vec, list) or not vec:
            return {"status": "error", "reason": "empty embedding", "model": model}
        arr = np.array(vec, dtype=np.float64)
        n = np.linalg.norm(arr)
        return {
            "status": "ok",
            "model": model,
            "dim": int(arr.size),
            "unit": (arr / n if n else arr).tolist(),
        }
    except Exception as exc:  # noqa: BLE001
        return {"status": "skipped", "reason": str(exc), "model": model}


def euclidean(a: list[float], b: list[float]) -> float:
    x, y = np.array(a, dtype=np.float64), np.array(b, dtype=np.float64)
    if x.shape != y.shape:
        raise ValueError("vector length mismatch")
    return float(np.linalg.norm(x - y))


def cosine_distance(a: list[float], b: list[float]) -> float:
    x, y = np.array(a, dtype=np.float64), np.array(b, dtype=np.float64)
    nx, ny = np.linalg.norm(x), np.linalg.norm(y)
    if not nx or not ny:
        return 1.0
    return float(1.0 - np.dot(x, y) / (nx * ny))


def render_glyph(mag: list[float], phase: list[float], path: Path, title: str = "") -> None:
    """Fourier-epicycle path from the top magnitude bins (skip DC)."""
    mag_a = np.array(mag, dtype=np.float64)
    phase_a = np.array(phase, dtype=np.float64)
    if mag_a.size < 3:
        mag_a = np.zeros(8)
        phase_a = np.zeros(8)
    # Ignore DC; take next EPICYCLES peaks.
    order = np.argsort(mag_a[1:])[::-1][:EPICYCLES] + 1
    radii = mag_a[order]
    if radii.sum() == 0:
        radii = np.linspace(0.2, 0.05, len(order))
    radii = radii / (radii.sum() or 1.0)
    speeds = order.astype(np.float64)
    phases = phase_a[order]

    steps = 1400
    xs, ys = [], []
    for i in range(steps):
        t = (2 * math.pi) * (i / (steps - 1))
        x = y = 0.0
        for r, w, p in zip(radii, speeds, phases):
            x += r * math.cos(w * t + p)
            y += r * math.sin(w * t + p)
        xs.append(x)
        ys.append(y)
    xs, ys = np.array(xs), np.array(ys)
    # Fit to the canvas with a margin.
    pad = 40
    span = max(xs.max() - xs.min(), ys.max() - ys.min(), 1e-9)
    scale = (GLYPH_PX - 2 * pad) / span
    cx = (xs.max() + xs.min()) / 2
    cy = (ys.max() + ys.min()) / 2
    pts = [
        (int((x - cx) * scale + GLYPH_PX / 2), int((y - cy) * scale + GLYPH_PX / 2))
        for x, y in zip(xs, ys)
    ]

    img = Image.new("RGB", (GLYPH_PX, GLYPH_PX), (8, 10, 16))
    draw = ImageDraw.Draw(img)
    # faint concentric rings
    for k in range(4, 12):
        r = int(k * (GLYPH_PX / 24))
        draw.ellipse((GLYPH_PX // 2 - r, GLYPH_PX // 2 - r, GLYPH_PX // 2 + r, GLYPH_PX // 2 + r), outline=(20, 28, 40))
    if len(pts) >= 2:
        draw.line(pts, fill=(220, 200, 140), width=2)
    draw.ellipse((pts[-1][0] - 4, pts[-1][1] - 4, pts[-1][0] + 4, pts[-1][1] + 4), fill=(240, 230, 180))
    if title:
        draw.text((12, 10), title[:60], fill=(180, 190, 200))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def tone_partials(mag: list[float]) -> list[dict]:
    """The exact partials render_wav() plays for this magnitude spectrum: the strongest non-DC bins
    mapped to 110·2^((bin mod 24)/12) Hz, amplitudes normalised to the loudest. A representation of
    the feature spectrum, not physics — returned so the hub can label each tone honestly."""
    mag_a = np.array(mag, dtype=np.float64)
    if mag_a.size < 2:
        return []
    order = np.argsort(mag_a[1:])[::-1][:5] + 1
    amps = mag_a[order]
    if amps.sum() == 0:
        amps = np.ones_like(amps)
    amps = amps / amps.max()
    freqs = 110.0 * (2 ** ((order % 24) / 12.0))
    return [{"bin": int(b), "hz": round(float(f), 2), "amp": round(float(a), 4)} for b, f, a in zip(order, freqs, amps)]


def render_wav(mag: list[float], path: Path, seconds: float = WAV_SECONDS) -> None:
    """Short chord/arpeggio: map the strongest non-DC bins to audible frequencies."""
    mag_a = np.array(mag, dtype=np.float64)
    order = np.argsort(mag_a[1:])[::-1][:5] + 1
    amps = mag_a[order]
    if amps.sum() == 0:
        amps = np.ones_like(amps)
    amps = amps / amps.max()
    # Map bin index to a gentle audible range (A2–A5-ish) without claiming musical meaning.
    freqs = 110.0 * (2 ** ((order % 24) / 12.0))
    n = int(SAMPLE_RATE * seconds)
    t = np.arange(n) / SAMPLE_RATE
    sig = np.zeros(n, dtype=np.float64)
    # staggered onsets = a short arpeggio that becomes a chord
    for i, (f, a) in enumerate(zip(freqs, amps)):
        onset = int(0.08 * i * SAMPLE_RATE)
        env = np.zeros(n)
        if onset < n:
            remain = n - onset
            # attack-decay
            att = min(int(0.02 * SAMPLE_RATE), remain)
            env[onset : onset + att] = np.linspace(0, 1, att)
            env[onset + att :] = np.linspace(1, 0, remain - att) ** 1.4
        sig += a * env * np.sin(2 * math.pi * f * t)
    peak = np.max(np.abs(sig)) or 1.0
    sig = 0.35 * sig / peak
    pcm = np.int16(np.clip(sig, -1, 1) * 32767)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(pcm.tobytes())


def stitch_wavs(paths: list[Path], out: Path, gap_seconds: float = 0.25) -> None:
    frames = []
    gap = np.int16(np.zeros(int(SAMPLE_RATE * gap_seconds)))
    for i, p in enumerate(paths):
        with wave.open(str(p), "rb") as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != SAMPLE_RATE:
                raise ValueError(f"{p} is not a 22.05 kHz mono 16-bit wav")
            frames.append(np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16))
        if i < len(paths) - 1:
            frames.append(gap)
    audio = np.concatenate(frames) if frames else np.int16([])
    out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(audio.tobytes())


def snapshot(anchor_id: str, text: str, out_dir: Path, note: str = "", phase: str = "") -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    feats = feature_vector(text)
    embed = try_embedding(text)
    glyph = out_dir / f"{anchor_id}.png"
    wav = out_dir / f"{anchor_id}.wav"
    render_glyph(feats["fft_magnitude"], feats["fft_phase"], glyph, title=anchor_id)
    render_wav(feats["fft_magnitude"], wav)
    rec = {
        "id": anchor_id,
        "phase": phase or anchor_id,
        "note": note,
        "n_chars": feats["n_chars"],
        "n_words": feats["n_words"],
        "text_sha256": _sha(text),
        "glyph": str(glyph),
        "wav": str(wav),
        "unit": feats["unit"],
        "fft_magnitude": feats["fft_magnitude"],
        "fft_phase": feats["fft_phase"],
        "embedding": embed,
    }
    (out_dir / f"{anchor_id}.json").write_text(json.dumps({k: v for k, v in rec.items() if k not in {"fft_magnitude", "fft_phase"}}, indent=2) + "\n")
    # Keep the full spectrum beside it for reproducibility.
    (out_dir / f"{anchor_id}.spectrum.json").write_text(
        json.dumps({"id": anchor_id, "fft_magnitude": feats["fft_magnitude"], "fft_phase": feats["fft_phase"], "unit": feats["unit"]}, indent=2) + "\n"
    )
    return rec


def _sha(text: str) -> str:
    import hashlib
    return hashlib.sha256((text or "").encode("utf-8")).hexdigest()


def load_manifest(dir_path: Path) -> dict:
    p = dir_path / "manifest.json"
    if p.exists():
        return json.loads(p.read_text())
    return {"anchors": [], "drift": []}


def save_manifest(dir_path: Path, man: dict) -> None:
    (dir_path / "manifest.json").write_text(json.dumps(man, indent=2) + "\n")


def add_to_manifest(dir_path: Path, rec: dict, text: str) -> dict:
    man = load_manifest(dir_path)
    slim = {k: rec[k] for k in rec if k not in {"unit", "fft_magnitude", "fft_phase", "embedding"}}
    slim["embedding_status"] = (rec.get("embedding") or {}).get("status")
    # Replace if same id
    man["anchors"] = [a for a in man.get("anchors") or [] if a.get("id") != rec["id"]]
    man["anchors"].append(slim)
    # Write side-car files first so drift can see this anchor's embedding.
    (dir_path / f"{rec['id']}.txt").write_text(text)
    if rec.get("embedding"):
        (dir_path / f"{rec['id']}.embed.json").write_text(json.dumps(rec["embedding"], indent=2) + "\n")
    before_path = dir_path / "BEFORE.json"
    drift_row = {"id": rec["id"], "vs": "BEFORE"}
    if rec["id"] != "BEFORE" and before_path.exists():
        before = json.loads(before_path.read_text())
        # unit is stored in spectrum file to keep manifest small — load spectrum or the snapshot json.
        # BEFORE.json may not include unit if we stripped it. Load spectrum.
        bspec = json.loads((dir_path / "BEFORE.spectrum.json").read_text())
        aspec = json.loads((dir_path / f"{rec['id']}.spectrum.json").read_text())
        drift_row["euclidean"] = round(euclidean(bspec["unit"], aspec["unit"]), 6)
        drift_row["cosine_distance"] = round(cosine_distance(bspec["unit"], aspec["unit"]), 6)
        be = before.get("embedding") if "embedding" in before else rec.get("embedding")
        # embedding in BEFORE.json was stripped; read from the unstripped? We stripped unit and embedding from BEFORE.json
        # Store embedding unit in BEFORE.embed.json if present.
        bemb = dir_path / "BEFORE.embed.json"
        aemb = dir_path / f"{rec['id']}.embed.json"
        if bemb.exists() and aemb.exists():
            bv = json.loads(bemb.read_text())
            av = json.loads(aemb.read_text())
            if bv.get("status") == "ok" and av.get("status") == "ok":
                drift_row["embedding_cosine_distance"] = round(cosine_distance(bv["unit"], av["unit"]), 6)
    man["drift"] = [d for d in man.get("drift") or [] if d.get("id") != rec["id"]]
    if rec["id"] != "BEFORE":
        man["drift"].append(drift_row)
    save_manifest(dir_path, man)
    return man


def stitch_and_report(dir_path: Path) -> dict:
    man = load_manifest(dir_path)
    # Preserve recording order in the manifest
    ids = [a["id"] for a in man.get("anchors") or []]
    wavs = [dir_path / f"{i}.wav" for i in ids if (dir_path / f"{i}.wav").exists()]
    song = dir_path / "song.wav"
    if wavs:
        stitch_wavs(wavs, song)
    man["song"] = str(song) if wavs else None
    save_manifest(dir_path, man)
    return man


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="anchors", description="Truth Lens Fourier anchors")
    sub = p.add_subparsers(dest="cmd")
    s = sub.add_parser("snapshot")
    s.add_argument("--id", required=True)
    s.add_argument("--text-file", type=Path, required=True)
    s.add_argument("--out", type=Path, required=True)
    s.add_argument("--note", default="")
    s.add_argument("--phase", default="")
    st = sub.add_parser("stitch")
    st.add_argument("--dir", type=Path, required=True)
    args = p.parse_args(argv)
    if args.cmd == "snapshot":
        text = args.text_file.read_text(encoding="utf-8")
        rec = snapshot(args.id, text, args.out, note=args.note, phase=args.phase or args.id)
        add_to_manifest(args.out, rec, text)
        print(f"wrote anchor {args.id} -> {args.out}")
        return 0
    if args.cmd == "stitch":
        man = stitch_and_report(args.dir)
        print(json.dumps({"song": man.get("song"), "drift": man.get("drift")}, indent=2))
        return 0
    p.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
