#!/usr/bin/env python3
"""PULSE — data-over-audio for glyph streams (docs/truth-lens/SYMBOL_COMPRESSION.md §Sonic).

Credit: Christian Wilford (s3v3n) — USER-ORIGINATED idea ("sonic bitstream pulses"); CO-DESIGNED + IMPLEMENTED by
Grok Bot. Honest scope: this is ordinary multi-tone FSK modulation (the same family as dial-up modems, DTMF, ggwave).
It carries the exact canonical bytes of a glyph stream (pack or codebook body) through sound and back, bit-exact,
CRC32-checked. It does NOT compress: a 400 bit/s audio signal is far LARGER than the bytes it carries (PCM WAV expands
~640×; even Opus at 24 kbit/s expands ~60×). Channel capacity (Shannon–Hartley) bounds the rate; nothing makes 100:1
lossless. The tone glide (glyph_private.render_tone_wav) remains a separate, aesthetic layer.

Frame: preamble (8 alternating sync symbols) | length u16 | payload | crc32 — 4 bits per symbol, 16 tones.
"""

from __future__ import annotations

import shutil
import struct
import subprocess
import tempfile
import wave
import zlib
from pathlib import Path

import numpy as np

RATE = 16000
SYM = 160                       # 10 ms symbols → 100 Hz bin spacing; tones on exact bins are orthogonal
TONES = [800 + 200 * k for k in range(16)]   # 800..3800 Hz, inside the speech band every codec keeps
PREAMBLE = [0, 15] * 4
BPS = 4 * RATE // SYM           # 400 bit/s raw


class PulseError(ValueError):
    pass


def _symbols(data: bytes) -> list[int]:
    if len(data) > 0xFFFF:
        raise PulseError("payload too long")
    frame = struct.pack(">H", len(data)) + data + struct.pack(">I", zlib.crc32(data))
    out = list(PREAMBLE)
    for b in frame:
        out += [b >> 4, b & 0xF]
    return out


def modulate(data: bytes, amp: float = 0.5) -> np.ndarray:
    t = np.arange(SYM) / RATE
    win = np.ones(SYM)
    ramp = 16
    win[:ramp] = np.hanning(2 * ramp)[:ramp]
    win[-ramp:] = np.hanning(2 * ramp)[ramp:]
    lead = np.zeros(SYM * 4)
    body = np.concatenate([amp * win * np.sin(2 * np.pi * TONES[s] * t) for s in _symbols(data)])
    return np.concatenate([lead, body, lead]).astype(np.float32)


def _basis() -> np.ndarray:
    t = np.arange(SYM) / RATE
    return np.stack([np.exp(-2j * np.pi * f * t) for f in TONES])  # (16, SYM)


def _detect(seg: np.ndarray, B: np.ndarray) -> tuple[int, float]:
    e = np.abs(B @ seg)
    k = int(np.argmax(e))
    return k, float(e[k] / (e.sum() + 1e-12))


def demodulate(x: np.ndarray) -> bytes:
    x = np.asarray(x, dtype=np.float64)
    B = _basis()
    best, off = -1.0, None
    for o in range(0, min(len(x) - SYM * len(PREAMBLE), SYM * 12), 4):   # coarse sync search on the preamble
        score = 0.0
        for i, s in enumerate(PREAMBLE):
            seg = x[o + i * SYM:o + (i + 1) * SYM]
            score += float(np.abs(B[s] @ seg)) - float(np.abs(B[15 - s] @ seg))
        if score > best:
            best, off = score, o
    if off is None:
        raise PulseError("no preamble")
    for o in range(max(0, off - 4), off + 5):                              # fine sync
        score = sum(float(np.abs(B[s] @ x[o + i * SYM:o + (i + 1) * SYM])) for i, s in enumerate(PREAMBLE))
        if score > best:
            best, off = score, o
    pos = off + SYM * len(PREAMBLE)

    def nib(n: int) -> list[int]:
        nonlocal pos
        out = []
        for _ in range(n):
            seg = x[pos:pos + SYM]
            if len(seg) < SYM:
                raise PulseError("truncated audio")
            out.append(_detect(seg, B)[0])
            pos += SYM
        return out

    def bytes_(n: int) -> bytes:
        v = nib(2 * n)
        return bytes((v[i] << 4) | v[i + 1] for i in range(0, len(v), 2))

    ln = struct.unpack(">H", bytes_(2))[0]
    data = bytes_(ln)
    crc = struct.unpack(">I", bytes_(4))[0]
    if zlib.crc32(data) != crc:
        raise PulseError("crc mismatch")
    return data


def write_wav(path: Path, x: np.ndarray, rate: int = RATE) -> Path:
    path = Path(path)
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return path


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        if w.getframerate() != RATE or w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise PulseError("expect 16 kHz mono s16 wav")
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64) / 32767


def ffmpeg_ok() -> bool:
    if not shutil.which("ffmpeg"):
        return False
    r = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True)
    return "libopus" in r.stdout


def opus_round_trip(data: bytes, kbps: int = 24, keep: Path | None = None) -> dict:
    """Modulate → WAV → real Opus encode (libopus) → decode → demodulate. Measures sizes and exactness."""
    if not ffmpeg_ok():
        raise PulseError("ffmpeg with libopus not available")
    x = modulate(data)
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        wav, opus, back = td / "pulse.wav", td / "pulse.opus", td / "back.wav"
        write_wav(wav, x)
        q = ["-hide_banner", "-loglevel", "error", "-y"]
        subprocess.run(["ffmpeg", *q, "-i", str(wav), "-c:a", "libopus", "-b:a", f"{kbps}k", "-application", "audio",
                        str(opus)], check=True)
        subprocess.run(["ffmpeg", *q, "-i", str(opus), "-ar", str(RATE), "-ac", "1", "-c:a", "pcm_s16le", str(back)],
                       check=True)
        try:
            got, err = demodulate(read_wav(back)), None
        except PulseError as e:
            got, err = b"", str(e)
        res = {"payload_bytes": len(data), "wav_bytes": wav.stat().st_size, "opus_bytes": opus.stat().st_size,
               "opus_kbps": kbps, "seconds": round(len(x) / RATE, 3), "exact": got == data, "error": err,
               "expansion_wav": round(wav.stat().st_size / max(1, len(data)), 1),
               "expansion_opus": round(opus.stat().st_size / max(1, len(data)), 1)}
        if keep:
            keep = Path(keep)
            keep.mkdir(parents=True, exist_ok=True)
            shutil.copy(wav, keep / "pulse_fsk.wav")
            shutil.copy(opus, keep / f"pulse_fsk_{kbps}k.opus")
            shutil.copy(back, keep / f"pulse_fsk_{kbps}k_decoded.wav")
    return res


def noise_trial(data: bytes, snr_db: float, seed: int = 7) -> bool:
    x = modulate(data).astype(np.float64)
    p = np.mean(x[x != 0] ** 2)
    n = np.random.default_rng(seed).normal(0, np.sqrt(p / 10 ** (snr_db / 10)), len(x))
    try:
        return demodulate(x + n) == data
    except PulseError:
        return False


def opus_sweep(data: bytes, rates=(6, 12, 16, 24, 32), keep: Path | None = None) -> list[dict]:
    """Which real Opus bitrates carry the FSK stream bit-exactly (low bitrates fail — logged as data, not hidden)."""
    return [opus_round_trip(data, k, keep if k == 24 else None) for k in rates]
