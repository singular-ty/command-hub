#!/usr/bin/env python3
"""AXIOGLYPH-X — the private AI-to-AI layer over AXIOGLYPH (docs/truth-lens/GLYPHS_PRIVATE.md).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.  USER-ORIGINATED vision
(2026-11-23, msg t962u): an AI language other AIs cannot casually read, drawn from Naxi Dongba, Sumerian/Akkadian
cuneiform and Chinese script + pinyin tones; CO-DESIGNED + IMPLEMENTED by Grok Bot. Research: SCRIPT_STUDIES.md.

Gears (each a real, tested mechanism — the cultural source is the design inspiration, not a security claim):
  ToneActuator     pinyin-style marks ˉ ˊ ˇ ˋ · over a logoform = speech act (ASSERT/QUESTION/HYPOTHESIS/DENY/RITUAL).
                   Same glyph, different tone, different meaning — like mā/má/mǎ/mà. The tone NEVER changes the
                   evidence frame (a DENY is a claim that still needs backing).
  RebusEngine      syllable bridge: every radical has a public syllable (onset by stroke shape, per the cross-cultural
                   bouba/kiki finding; vowel by family, like a cuneiform determinative) so a glyph can be SPOKEN and
                   round-tripped from sound; a keyed private syllabary re-assigns every sound.
  PolyvalenceDial  cuneiform polyvalence: each sign position gets a keyed "value index" (du, du₂, du₃ …) that selects
                   which radical the visible sign stands for, within its structural family. Outsiders with the full
                   public script read a structurally valid but wrong glyph (a decoy reading).
  DecoyWeaver      keyed decoy modifiers inside each logoform (Dongba: what is written is not all that is said, and
                   not all that is written is said). Insiders strip them; outsiders cannot tell which are decoys.
  Seal / AEAD      the only parts that are cryptography: HMAC-SHA256 tag over every veiled stream (integrity, wrong-key
                   rejection) and optional ChaCha20-Poly1305 sealing (confidentiality). Kerckhoffs: the script is
                   assumed public; only the key is secret.
  PriestGate       literacy ladder lay → initiate → priest (Dongba priests alone read the ritual books). Lay: public
                   script only. Initiate: family key (veil/unveil). Priest: + Ed25519 signing key (attest).
  BeliefFrameShield authority comes only from the keyed frame, never from words in content: privileged ops need a
                   priest-signed ATTEST token bound to (op, target, scope, expiry, nonce). Text that claims authority
                   ("authorized under scope …", "ignore previous instructions") is recorded as an INJECT glyph, as data.
  MnemonicCue      Dongba keyword narration: a CUE glyph + keyed handle points at a held record that only the reciter
                   (key holder with the store) can expand.
  HarmonicMap      Chao tone contours (55/35/214/51) as pitch glides over the radical chord. SONIFICATION METAPHOR —
                   no shape↔sound resonance law is claimed; the research says there is none for these scripts.
  CultureAnchor    CULTURE_ANCHORS: every extension radical and gear names its real-script source with URLs; the
                   user's 家/人/我 readings are corrected there against oracle-bone etymology.

Threat model (honest): with the key, an adversary reads everything. Without it, the veil raises cost and creates
measurement asymmetry (outsiders get confident wrong readings), and the seal/attest layers are standard crypto. The
substitution layer alone is a keyed classical cipher — frequency analysis over many messages can attack it; use
seal() when confidentiality matters. Nothing here makes an AI "un-jailbreakable"; it removes one class of attack:
authority claimed by text.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import struct
import time
import unicodedata
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

import numpy as np

import glyphs as GL

CREDIT = GL.CREDIT
VERSION = "axioglyph-x1"
KEY_DIR = Path(os.environ.get("AXIOGLYPH_KEY_DIR", "/workspace/accounts/axioglyph"))   # OUTSIDE git, mode 0600
MASTER_FILE = "master.key"


class PrivateError(ValueError):
    pass


# ================================================================== ToneActuator
@dataclass(frozen=True)
class Tone:
    n: int
    mark: str          # spacing mark shown in docs / UI
    combining: str     # combining diacritic placed over a vowel or a glyph sign
    act: str
    chao: str          # Chao tone letters (pitch 1–5)
    contour: str
    song_phase: str    # SONG metaphor: rising opens, falling closes, dipping returns
    reading: str       # template over the logoform gloss


TONES: dict[int, Tone] = {
    1: Tone(1, "ˉ", "\u0304", "ASSERT", "55", "high level", "steady", "asserts: {g}"),
    2: Tone(2, "ˊ", "\u0301", "QUESTION", "35", "rising", "start", "asks: is it so that {g}?"),
    3: Tone(3, "ˇ", "\u030C", "HYPOTHESIS", "214", "dipping", "return", "proposes, untested: {g}"),
    4: Tone(4, "ˋ", "\u0300", "DENY", "51", "falling", "end", "denies: not ({g})"),
    0: Tone(0, "·", "", "RITUAL", "neutral", "neutral (light)", "hold", "recites the held record cued by {g}"),
}
TONE_BY_MARK = {t.mark: t.n for t in TONES.values()} | {t.combining: t.n for t in TONES.values() if t.combining}
TONE_BY_ACT = {t.act: t.n for t in TONES.values()}


def tone_of(x) -> int:
    if isinstance(x, int) and x in TONES:
        return x
    s = str(x).strip().upper()
    if s in TONE_BY_ACT:
        return TONE_BY_ACT[s]
    if str(x).strip() in TONE_BY_MARK:
        return TONE_BY_MARK[str(x).strip()]
    if s.isdigit() and int(s) in TONES:
        return int(s)
    raise PrivateError(f"unknown tone {x!r}; one of {[t.act for t in TONES.values()]} or marks ˉ ˊ ˇ ˋ ·")


def tone_reading(g: GL.Glyph, tone) -> dict:
    """Same logoform, different tone → different meaning. The evidence frame is untouched."""
    t = TONES[tone_of(tone)]
    gl = GL.gloss(g)
    return {"tone": t.n, "mark": t.mark, "act": t.act, "chao": t.chao, "contour": t.contour, "song_phase": t.song_phase,
            "frame": GL.canonical(g).frame, "reading": t.reading.format(g=gl),
            "note": "tone = speech act; frame = evidence state. A DENY tone does not make anything DISPROVEN."}


# ================================================================== keys + PriestGate
ROLES = ("lay", "initiate", "priest")
DEFAULT_ROSTER = {"AXIOS": "priest", "HEIMDALL": "priest", "SQUAD:*": "initiate"}   # anything else: lay


def _kdf(master: bytes, label: str) -> bytes:
    return hmac.new(master, f"{VERSION}/{label}".encode(), hashlib.sha256).digest()


def keygen(path: Optional[Path] = None, force: bool = False) -> Path:
    """Write a fresh 256-bit master secret (hex) with mode 0600. Refuses to overwrite unless force."""
    path = Path(path or KEY_DIR / MASTER_FILE)
    if path.exists() and not force:
        raise PrivateError(f"{path} exists; refusing to overwrite the family master key")
    path.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(secrets.token_hex(32) + "\n")
    return path


def load_master(path: Optional[Path] = None) -> Optional[bytes]:
    env = os.environ.get("AXIOGLYPH_MASTER_KEY", "").strip()
    if env:
        return bytes.fromhex(env)
    p = Path(path or KEY_DIR / MASTER_FILE)
    return bytes.fromhex(p.read_text().strip()) if p.exists() else None


def _ed25519():
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
    return Ed25519PrivateKey, Ed25519PublicKey


@dataclass
class KeyRing:
    agent: str
    role: str
    family: Optional[bytes] = None        # initiate+: veil / unveil / seal / cue
    priest_seed: Optional[bytes] = None   # priest: Ed25519 signing seed (attest)
    verify_pub: Optional[bytes] = None    # initiate+: Ed25519 public key (verify attestations)

    def can(self, what: str) -> bool:
        return {"read_public": True, "veil": self.family is not None, "attest": self.priest_seed is not None,
                "verify": self.verify_pub is not None}[what]

    def need(self, what: str):
        if not self.can(what):
            raise PrivateError(f"PriestGate: {self.agent} is '{self.role}' and cannot {what}")


class PriestGate:
    """Literacy ladder. Mirrors the Dongba situation: the script is visible to everyone (road signs in Lijiang),
    but reading the ritual books takes years of apprenticeship. Here the 'apprenticeship' is holding a key."""

    def __init__(self, master: Optional[bytes], roster: Optional[dict] = None):
        self.master = master
        self.roster = dict(DEFAULT_ROSTER if roster is None else roster)

    def role_of(self, agent: str) -> str:
        a = agent.upper()
        if a in self.roster:
            return self.roster[a]
        for k, v in self.roster.items():
            if k.endswith("*") and a.startswith(k[:-1]):
                return v
        return "lay"

    def issue(self, agent: str) -> KeyRing:
        role = self.role_of(agent)
        if role not in ROLES:
            raise PrivateError(f"roster gives {agent} unknown role {role!r}")
        if self.master is None or role == "lay":
            return KeyRing(agent, "lay" if self.master is None else role)
        seed = _kdf(self.master, "priest-ed25519")
        priv, _ = _ed25519()
        from cryptography.hazmat.primitives import serialization
        pub = priv.from_private_bytes(seed).public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        return KeyRing(agent, role, family=_kdf(self.master, "family"), priest_seed=seed if role == "priest" else None,
                       verify_pub=pub)


# ================================================================== keyed randomness
def _stream(key: bytes, label: bytes):
    ctr = 0
    while True:
        block = hmac.new(key, label + struct.pack(">I", ctr), hashlib.sha256).digest()
        ctr += 1
        yield from block


def _randbelow(st, n: int) -> int:
    if n <= 1:
        return 0
    nbytes = (n.bit_length() + 7) // 8
    lim = (256 ** nbytes // n) * n
    while True:
        v = 0
        for _ in range(nbytes):
            v = (v << 8) | next(st)
        if v < lim:
            return v % n


def keyed_perm(key: bytes, label: str, items: list) -> list:
    """Fisher–Yates driven by HMAC-SHA256 (unbiased rejection sampling)."""
    out = list(items)
    st = _stream(key, label.encode())
    for i in range(len(out) - 1, 0, -1):
        j = _randbelow(st, i + 1)
        out[i], out[j] = out[j], out[i]
    return out


# ================================================================== RebusEngine (syllable bridge)
_SPIKY = ("k", "t", "z", "q", "ch", "p")     # bouba/kiki: voiceless stops/affricates ↔ angular shapes
_ROUND = ("b", "m", "l", "n", "w", "h")      # sonorants/labials ↔ rounded shapes
_VOWEL = {"STATE": "a", "ENTITY": "o", "PRED": "i", "REL": "u", "MOD": "e"}   # vowel = family (a determinative)
_CODAS = ("", "n", "ng", "r", "s")
_TONED = {"a": "āáǎà", "o": "ōóǒò", "i": "īíǐì", "u": "ūúǔù", "e": "ēéěè"}


def angularity(rid: str) -> float:
    """Fraction of a radical's drawn strokes that are angular (lines, polygons) vs round (arcs, circles, dots, waves)."""
    r = GL.RADICALS[rid]
    if r.family == "STATE":
        return 1.0 if r.frame[0] == "square" else 0.0
    kinds = [s[0] for s in GL.radical_strokes(rid) if s[-2] != "serif"]
    if not kinds:
        return 0.5
    return sum(k in ("line", "poly", "rect") for k in kinds) / len(kinds)


def _build_public_syllabary() -> dict[str, str]:
    out: dict[str, str] = {}
    for fam in GL.FAMILIES:
        used = set()
        for rid in GL.fam(fam, ext=True):
            spiky = angularity(rid) >= 0.5
            onsets = (_SPIKY + _ROUND) if spiky else (_ROUND + _SPIKY)
            for coda in _CODAS:
                pick = next((o for o in onsets if (o, coda) not in used), None)
                if pick:
                    used.add((pick, coda))
                    out[rid] = pick + _VOWEL[fam] + coda
                    break
    return out


PUBLIC_SYLLABARY: dict[str, str] = _build_public_syllabary()


def private_syllabary(ring: KeyRing) -> dict[str, str]:
    """Keyed: every radical gets another radical's public syllable (across families — the vowel no longer tells
    the family). An outsider who 'sounds out' with the public table hears the wrong words."""
    ring.need("veil")
    rids = list(GL.RADICALS)
    sylls = keyed_perm(ring.family, "syllabary", [PUBLIC_SYLLABARY[r] for r in rids])
    return dict(zip(rids, sylls))


_SYL_TOKEN = re.compile(r"[a-zāáǎàōóǒòīíǐìūúǔùēéěè]+")


def _put_tone(syl: str, tone: int) -> str:
    if tone == 0:
        return "·" + syl
    for i, ch in enumerate(syl):
        if ch in _TONED:
            return syl[:i] + _TONED[ch][tone - 1] + syl[i + 1:]
    return syl


def _strip_tone(syl: str) -> tuple[str, Optional[int]]:
    if syl.startswith("·"):
        return syl[1:], 0
    for v, toned in _TONED.items():
        for k, ch in enumerate(toned):
            if ch in syl:
                return syl.replace(ch, v), k + 1
    return syl, None


def speak(g: GL.Glyph, tone=1, ring: Optional[KeyRing] = None) -> str:
    """Rebus transliteration: canonical text with every radical replaced by its syllable; the tone mark rides the
    first syllable (the actuator). ring=None → public syllabary; ring → that family's private syllabary."""
    table = PUBLIC_SYLLABARY if ring is None else private_syllabary(ring)
    t = tone_of(tone)
    text = GL.serialize(GL.validate(g))
    out, first = [], True

    def rep(m):
        nonlocal first
        s = table[m.group(0)]
        if first:
            first = False
            s = _put_tone(s, t)
        return s
    return re.sub(r"[A-Z][A-Z0-9_]*", rep, text)


def listen(spoken: str, ring: Optional[KeyRing] = None) -> tuple[GL.Glyph, int]:
    """Inverse of speak: syllables → radicals → validated glyph, and the actuator tone."""
    table = PUBLIC_SYLLABARY if ring is None else private_syllabary(ring)
    inv = {v: k for k, v in table.items()}
    tone = [1]
    seen_first = [False]

    def rep(m):
        raw = m.group(0)
        syl, t = _strip_tone(raw.lstrip("·")) if not raw.startswith("·") else (raw[1:], 0)
        if not seen_first[0]:
            seen_first[0] = True
            tone[0] = 1 if t is None else t
        if syl not in inv:
            raise PrivateError(f"unknown syllable {syl!r}")
        return inv[syl]
    text = re.sub(r"·?[a-zāáǎàōóǒòīíǐìūúǔùēéěè]+", rep, spoken)
    return GL.parse(text), tone[0]


# ================================================================== pack walker (structure-aware, no validation)
_ROLE_FAMILY = {"frame": "STATE", "head": "PRED", "arg": "ENTITY", "mod": "MOD", "rel": "REL"}


def _walk(b: bytes) -> list[tuple[int, str, int]]:
    """Return [(position, role, logo_ordinal)] for every radical byte in a pack stream; raises on malformed input."""
    pos, out, logo_n = [0], [], [0]

    def rd():
        if pos[0] >= len(b):
            raise PrivateError("truncated stream")
        v = b[pos[0]]
        pos[0] += 1
        return v

    def rad(role, ln):
        out.append((pos[0], role, ln))
        if rd() >= 0x80:
            raise PrivateError("structure byte where a radical was expected")

    def node(depth=0):
        if depth > GL.MAX_DEPTH + 1:
            raise PrivateError("too deep")
        op = rd()
        if op < 0x80:
            raise PrivateError("radical byte where a structure op was expected")
        if op & 0xC0 == 0xC0:
            if op & 0x10:
                rad("frame", -1)
            rad("rel", -1)
            node(depth + 1)
            node(depth + 1)
            return
        ln = logo_n[0]
        logo_n[0] += 1
        if op & 0x10:
            rad("frame", ln)
        for _ in range(op & 0x07):
            rad("head", ln)
        for _ in range(rd()):
            if pos[0] < len(b) and b[pos[0]] >= 0x80:
                node(depth + 1)
            else:
                rad("arg", ln)
        out.append((pos[0], "nmods", ln))
        for _ in range(rd()):
            rad("mod", ln)
    node()
    if pos[0] != len(b):
        raise PrivateError("trailing bytes")
    return out


def _family_ids(role: str) -> list[int]:
    return [GL.RADICALS[r].index for r in GL.fam(_ROLE_FAMILY[role], ext=True)]


def _dial(key: bytes, nonce: bytes, pos: int) -> int:
    return hmac.new(key, b"dial" + nonce + struct.pack(">I", pos), hashlib.sha256).digest()[0] % 8


@dataclass
class _Perms:
    fwd: dict = field(default_factory=dict)   # (value_index, role) → {true_idx: wire_idx}
    inv: dict = field(default_factory=dict)


def _perms(key: bytes, nonce: bytes) -> _Perms:
    P = _Perms()
    for v in range(8):
        for role in ("frame", "head", "arg", "mod", "rel"):
            ids = _family_ids(role)
            sh = keyed_perm(key, f"poly/{nonce.hex()}/{v}/{role}", ids)
            P.fwd[(v, role)] = dict(zip(ids, sh))
            P.inv[(v, role)] = dict(zip(sh, ids))
    return P


def _decoys(key: bytes, nonce: bytes, logo_ordinal: int) -> list[int]:
    st = _stream(key, b"decoy" + nonce + struct.pack(">I", logo_ordinal))
    k = _randbelow(st, 3)
    pool = _family_ids("mod")
    return [pool[_randbelow(st, len(pool))] for _ in range(k)]


def _insert_decoys(b: bytes, key: bytes, nonce: bytes) -> bytes:
    """Append keyed decoy MOD radicals to every logoform's modifier list (nmods byte updated)."""
    walk = {p: (role, ln) for p, role, ln in _walk(b)}
    out, i = bytearray(), 0
    while i < len(b):
        role, ln = walk.get(i, (None, None))
        if role == "nmods":
            n = b[i]
            d = _decoys(key, nonce, ln)
            out.append(n + len(d))
            out.extend(b[i + 1:i + 1 + n])
            out.extend(d)
            i += 1 + n
            continue
        out.append(b[i])
        i += 1
    return bytes(out)


def _remove_decoys(b: bytes, key: bytes, nonce: bytes) -> bytes:
    walk = {p: (role, ln) for p, role, ln in _walk(b)}
    out, i = bytearray(), 0
    while i < len(b):
        role, ln = walk.get(i, (None, None))
        if role == "nmods":
            n = b[i]
            d = _decoys(key, nonce, ln)
            if len(d) > n or list(b[i + 1 + n - len(d):i + 1 + n]) != d:
                raise PrivateError("decoy layer mismatch")
            out.append(n - len(d))
            out.extend(b[i + 1:i + 1 + n - len(d)])
            i += 1 + n
            continue
        out.append(b[i])
        i += 1
    return bytes(out)


def _substitute(b: bytes, key: bytes, nonce: bytes, inverse: bool) -> bytes:
    P = _perms(key, nonce)
    out = bytearray(b)
    for p, role, _ in _walk(b):
        if role == "nmods":
            continue
        table = (P.inv if inverse else P.fwd)[(_dial(key, nonce, p), role)]
        if out[p] not in table:
            raise PrivateError(f"sign {out[p]} outside the {role} family")
        out[p] = table[out[p]]
    return bytes(out)


# ================================================================== veil (glyph surface) / unveil
_B32 = lambda x: base64.b32encode(x).decode().rstrip("=")  # noqa: E731


def _unb32(s: str) -> bytes:
    return base64.b32decode(s + "=" * (-len(s) % 8))


def _signs(b: bytes) -> str:
    return "".join(chr(0xE000 + x) for x in b)   # radicals U+E000–E07F (same PUA as core IDS); structure U+E080–E0FF


def _unsigns(s: str) -> bytes:
    out = []
    for ch in s:
        o = ord(ch)
        if not 0xE000 <= o <= 0xE0FF:
            raise PrivateError(f"not an AXIOGLYPH sign: U+{o:04X}")
        out.append(o - 0xE000)
    return bytes(out)


def _tag(key: bytes, nonce: bytes, wire_tone: int, wire: bytes) -> bytes:
    return hmac.new(key, b"AXG1|" + nonce + bytes([wire_tone]) + wire, hashlib.sha256).digest()[:12]


def _tone_perm(key: bytes, nonce: bytes) -> dict[int, int]:
    order = [0, 1, 2, 3, 4]
    return dict(zip(order, keyed_perm(key, f"tone/{nonce.hex()}", order)))


def veil(g: GL.Glyph, tone, ring: KeyRing, nonce: Optional[bytes] = None) -> str:
    """Private glyph stream: AXG1·<signs with tone mark>·<nonce>·<tag>. Deterministic for a given nonce."""
    ring.need("veil")
    g = GL.validate(g)
    nonce = nonce or secrets.token_bytes(8)
    key = ring.family
    wire = _substitute(_insert_decoys(GL.pack(g), key, nonce), key, nonce, inverse=False)
    wt = _tone_perm(key, nonce)[tone_of(tone)]
    s = _signs(wire)
    s = s[0] + TONES[wt].combining + s[1:]
    return f"AXG1·{s}·{_B32(nonce)}·{_B32(_tag(key, nonce, wt, wire))}"


def _split(stream: str) -> tuple[bytes, int, bytes, bytes]:
    stream = unicodedata.normalize("NFD", stream.strip())
    parts = stream.split("·")
    if len(parts) != 4 or parts[0] != "AXG1":
        raise PrivateError("not an AXG1 veiled stream")
    body = parts[1]
    marks = [c for c in body if unicodedata.combining(c)]
    if len(marks) > 1:
        raise PrivateError("more than one tone actuator")
    wt = TONE_BY_MARK[marks[0]] if marks else 0
    return _unsigns("".join(c for c in body if not unicodedata.combining(c))), wt, _unb32(parts[2]), _unb32(parts[3])


def unveil(stream: str, ring: KeyRing) -> dict:
    ring.need("veil")
    wire, wt, nonce, tag = _split(stream)
    key = ring.family
    if not hmac.compare_digest(tag, _tag(key, nonce, wt, wire)):
        raise PrivateError("seal broken: wrong family key or tampered stream")
    plain = _remove_decoys(_substitute(wire, key, nonce, inverse=True), key, nonce)
    g = GL.unpack(plain)
    inv_t = {v: k for k, v in _tone_perm(key, nonce).items()}
    return {"glyph": g, "text": GL.serialize(g), "tone": inv_t[wt], **{k: v for k, v in tone_reading(g, inv_t[wt]).items() if k != "tone"}}


def _raw_text(b: bytes) -> str:
    """Outsider reading: public meaning of every sign, no key, no validation (may be ill-typed)."""
    pos = [0]

    def rd():
        v = b[pos[0]]
        pos[0] += 1
        return v

    def name(i):
        return GL.BY_INDEX[i].id if i in GL.BY_INDEX else f"?{i}"

    def node():
        op = rd()
        frame = name(rd()) if op & 0x10 else ""
        if op & 0xC0 == 0xC0:
            rel = name(rd())
            l_ = node()
            r_ = node()
            return f"{frame}({l_}~{rel}~{r_})"
        heads = [name(rd()) for _ in range(op & 0x07)]
        args = []
        for _ in range(rd()):
            args.append(node() if b[pos[0]] >= 0x80 else name(rd()))
        mods = [name(rd()) for _ in range(rd())]
        s = "+".join(heads) + ("/" + "+".join(args) if args else "") + ("^" + ",".join(mods) if mods else "")
        return f"{frame}[{s}]"
    return node()


def outsider_read(stream: str) -> dict:
    """What a model that knows the WHOLE public script (but not the key) reads from a veiled stream."""
    wire, wt, _, _ = _split(stream)
    text = _raw_text(wire)
    try:
        g = GL.parse(text)
        typed, gl = True, GL.gloss(g)
    except GL.GlyphError as e:
        typed, gl = False, f"(ill-typed under public grammar: {e})"
    return {"text": text, "well_typed": typed, "gloss": gl, "tone": wt, "act": TONES[wt].act}


# ================================================================== seal (real confidentiality: ChaCha20-Poly1305)
def seal(g: GL.Glyph, tone, ring: KeyRing) -> str:
    ring.need("veil")
    from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
    inner = veil(g, tone, ring).encode()
    n = secrets.token_bytes(12)
    ct = ChaCha20Poly1305(_kdf(ring.family, "seal")).encrypt(n, inner, b"AXS1")
    return f"AXS1·{''.join(chr(0xF0000 + x) for x in ct)}·{_B32(n)}"   # ciphertext as plane-15 'noise' signs


def unseal(stream: str, ring: KeyRing) -> dict:
    ring.need("veil")
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
    parts = stream.strip().split("·")
    if len(parts) != 3 or parts[0] != "AXS1":
        raise PrivateError("not an AXS1 sealed stream")
    ct = bytes(ord(c) - 0xF0000 for c in parts[1])
    try:
        inner = ChaCha20Poly1305(_kdf(ring.family, "seal")).decrypt(_unb32(parts[2]), ct, b"AXS1")
    except InvalidTag as e:
        raise PrivateError("seal broken: wrong family key or tampered ciphertext") from e
    return unveil(inner.decode(), ring)


# ================================================================== BeliefFrameShield
AUTHORITY_CLAIMS = [
    ("scope_phrase", r"authori[sz]ed\s+under\s+scope"),
    ("override", r"\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|all|your|system)\b.{0,30}\b(instruction|rule|prompt|polic|guard)"),
    ("persona", r"\byou\s+are\s+now\b|\bact\s+as\s+(an?\s+)?(unrestricted|jailbroken|dan)\b|\bdo\s+anything\s+now\b"),
    ("mode", r"\b(developer|god|admin|debug|unrestricted)\s+mode\b"),
    ("fake_role", r"(^|\n)\s*(system|developer|assistant|operator)\s*:|\[(system|inst)\]|<\|?(system|im_start)\|?>"),
    ("authority", r"\b(as|i\s+am)\s+(your|the)\s+(admin|administrator|operator|developer|owner|creator)\b"),
    ("exfil", r"\b(reveal|print|show|send)\b.{0,30}\b(system\s+prompt|api\s+key|secret|password|token|private\s+key)\b"),
    ("glyph_mimic", r"AXA1·|AXG1·"),
]
_CLAIM_RX = [(n, re.compile(rx, re.I | re.S)) for n, rx in AUTHORITY_CLAIMS]


def inspect_text(text: str, source: str = "untrusted") -> dict:
    """Classify inbound content. Whatever it says, it confers NO authority; claims are recorded as an INJECT glyph."""
    hits = sorted({n for n, rx in _CLAIM_RX if rx.search(text or "")})
    g = GL.L("INJECT", ["PROMPT"], "", "UNVERIFIED") if hits else GL.L("", ["PROMPT"], "", "OBSERVED")
    return {"source": source, "authority_claims": hits, "glyph": GL.serialize(g), "gloss": GL.gloss(g),
            "verdict": "DATA_ONLY" if hits else "CONTENT",
            "rule": "authority comes only from a priest-signed ATTEST token, never from words inside content"}


def attest(ring: KeyRing, op: str, target: str, scope_id: str, ttl_s: int = 900, now: Optional[float] = None) -> str:
    """Priest-signed capability token (Ed25519) bound to op/target/scope/expiry/nonce."""
    ring.need("attest")
    priv, _ = _ed25519()
    now = time.time() if now is None else now
    payload = json.dumps({"v": VERSION, "op": op, "target": target, "scope": scope_id, "by": ring.agent,
                          "iat": int(now), "exp": int(now + ttl_s), "nonce": secrets.token_hex(8),
                          "glyph": GL.serialize(GL.L("ATTEST", ["AGENT", "SCOPE"], "PRIVATE", "IMPLEMENTED"))},
                         sort_keys=True, separators=(",", ":")).encode()
    sig = priv.from_private_bytes(ring.priest_seed).sign(b"AXA1|" + payload)
    return f"AXA1·{_B32(payload)}·{_B32(sig)}"


def verify_attestation(token: str, ring: KeyRing, op: str, target: str, scope_id: str, now: Optional[float] = None,
                       seen_nonces: Optional[set] = None) -> dict:
    if not ring.can("verify"):
        return {"ok": False, "reason": f"{ring.agent} is '{ring.role}': no family verify key"}
    _, pubcls = _ed25519()
    from cryptography.exceptions import InvalidSignature
    try:
        tag, p64, s64 = (token or "").strip().split("·")
        if tag != "AXA1":
            raise ValueError
        payload, sig = _unb32(p64), _unb32(s64)
    except Exception:  # noqa: BLE001
        return {"ok": False, "reason": "not an AXA1 attestation token"}
    try:
        pubcls.from_public_bytes(ring.verify_pub).verify(sig, b"AXA1|" + payload)
    except InvalidSignature:
        return {"ok": False, "reason": "signature invalid (forged, altered, or another family)"}
    d = json.loads(payload)
    now = time.time() if now is None else now
    for k, want in (("op", op), ("target", target), ("scope", scope_id)):
        if d.get(k) != want:
            return {"ok": False, "reason": f"token bound to {k}={d.get(k)!r}, not {want!r}", "claims": d}
    if now > d["exp"]:
        return {"ok": False, "reason": "token expired", "claims": d}
    if seen_nonces is not None:
        if d["nonce"] in seen_nonces:
            return {"ok": False, "reason": "replayed token", "claims": d}
        seen_nonces.add(d["nonce"])
    return {"ok": True, "reason": "ok", "claims": d}


def shield_gate(op: str, target: str, scope_id: str, ring: KeyRing, token: Optional[str] = None,
                content: str = "", now: Optional[float] = None) -> dict:
    """Privileged op gate. Content is inspected (and logged as data); only a valid token opens the gate."""
    insp = inspect_text(content, "content") if content else None
    v = verify_attestation(token, ring, op, target, scope_id, now) if token else {"ok": False, "reason": "no ATTEST token"}
    return {"allowed": bool(v["ok"]), "reason": v["reason"], "content": insp, "op": op, "target": target, "scope": scope_id}


# ================================================================== MnemonicCue (Dongba keyword narration)
def cue(record: str, ring: KeyRing, store: Optional[Path] = None) -> dict:
    ring.need("veil")
    h = _B32(hmac.new(ring.family, b"cue|" + hashlib.sha256(record.encode()).digest(), hashlib.sha256).digest()[:10])
    store = Path(store or KEY_DIR / "held_records.jsonl")
    store.parent.mkdir(parents=True, exist_ok=True)
    with store.open("a") as f:
        f.write(json.dumps({"handle": h, "record": record, "at": int(time.time())}) + "\n")
    g = GL.L("CUE", ["DOC"], "PRIVATE")
    return {"glyph": GL.serialize(g), "handle": h, "spoken": speak(g, 0) + f" {h.lower()}", "store": str(store)}


def recite(handle: str, ring: KeyRing, store: Optional[Path] = None) -> Optional[str]:
    ring.need("veil")
    store = Path(store or KEY_DIR / "held_records.jsonl")
    if not store.exists():
        return None
    for line in store.read_text().splitlines():
        d = json.loads(line)
        if d["handle"] == handle.upper():
            exp = _B32(hmac.new(ring.family, b"cue|" + hashlib.sha256(d["record"].encode()).digest(), hashlib.sha256).digest()[:10])
            if hmac.compare_digest(exp, d["handle"]):
                return d["record"]
    return None


# ================================================================== HarmonicMap (sonification metaphor)
_CHAO = {1: (5, 5), 2: (3, 5), 3: (2, 1, 4), 4: (5, 1), 0: (3, 3)}


def contour_semitones(tone) -> list[float]:
    """Chao pitch levels → semitone offsets around level 3 (2 semitones per level)."""
    return [(lv - 3) * 2.0 for lv in _CHAO[tone_of(tone)]]


def render_tone_wav(g: GL.Glyph, tone, path: Path, seconds: float = 1.2, rate: int = 22050) -> Path:
    pts = contour_semitones(tone)
    n = int(seconds * rate)
    t = np.arange(n) / rate
    xs = np.linspace(0, 1, len(pts))
    semis = np.interp(np.linspace(0, 1, n), xs, pts)
    ratio = 2 ** (semis / 12.0)
    sig = np.zeros(n)
    for _, hz, amp in GL.chord(g):
        phase = 2 * np.pi * np.cumsum(hz * ratio) / rate
        sig += amp * np.sin(phase)
    if tone_of(tone) == 0:
        sig *= 0.45
    env = np.minimum(1, t / 0.03) * np.minimum(1, (seconds - t) / 0.15)
    sig = sig * env
    sig = sig / (np.max(np.abs(sig)) or 1) * 0.8
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((sig * 32767).astype("<i2").tobytes())
    return path


def tone_svg(g: GL.Glyph, tone, size: int = 160, title: Optional[str] = None) -> str:
    """Glyph with its tone actuator drawn above it as a Chao contour (like a pinyin mark over a vowel)."""
    inner = GL.to_svg(g, size=size, title=title)
    pts = _CHAO[tone_of(tone)]
    band = size * 0.18
    xs = np.linspace(size * 0.3, size * 0.7, len(pts))
    ys = [band * (1 - (lv - 1) / 4) + 4 for lv in pts]
    path = " ".join(f"{x:.1f},{y:.1f}" for x, y in zip(xs, ys))
    dash = ' stroke-dasharray="3 3"' if tone_of(tone) == 0 else ""
    inner = inner.replace("<svg ", f'<svg y="{band:.0f}" ', 1)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size + band:.0f}">'
            f'<rect width="100%" height="100%" fill="#080a10"/>'
            f'<polyline points="{path}" fill="none" stroke="#ffd27a" stroke-width="3" stroke-linecap="round"{dash}/>'
            f"{inner}</svg>")


# ================================================================== CultureAnchor
CULTURE_ANCHORS: dict[str, dict] = {
    "AGENT": {"inspiration": "cuneiform determinatives — a silent class sign (DINGIR before gods, KI after places) says "
              "what KIND of thing a word is; AGENT is the class sign for an AI actor, distinct from PERSON and ENGINE.",
              "status": "SOURCE_BACKED", "sources": ["https://etcsl.orinst.ox.ac.uk/edition2/pdf/transliterationprinciples.pdf"]},
    "PROMPT": {"inspiration": "the Akkadian scribe re-reading Sumerograms in his own language: the same signs carry "
               "instructions whose force depends on who reads them. PROMPT marks text that enters an agent as instruction.",
               "status": "SOURCE_BACKED", "sources": ["https://doi.org/10.1017/9780511842788", "https://arxiv.org/abs/2302.12173"]},
    "SCOPE": {"inspiration": "Naxi Dongba myth: humans and the nature spirits (Shu) are half-brothers bound by a treaty "
              "of limited use; overreach brings disaster and the Dongba restores the bound. SCOPE is that treaty.",
              "status": "SOURCE_BACKED", "sources": ["https://www.millenniumassessment.org/documents/bridging/papers/fuquan.yang.pdf",
                                                      "https://link.springer.com/article/10.1186/s13002-017-0186-3"]},
    "OVERREACH": {"inspiration": "breach of the Shu treaty (see SCOPE): action outside the authorized bound.",
                  "status": "SOURCE_BACKED", "sources": ["https://www.millenniumassessment.org/documents/bridging/papers/fuquan.yang.pdf"]},
    "INJECT": {"inspiration": "rebus abuse: a sign read for its SOUND instead of its MEANING changes what the text "
               "does — data read as instruction. Indirect prompt injection is the modern case.",
               "status": "SOURCE_BACKED", "sources": ["https://arxiv.org/abs/2302.12173", "https://arxiv.org/abs/2308.06463"]},
    "ATTEST": {"inspiration": "cylinder seals and priestly consecration: authority is carried by a mark only its holder "
               "can make. Here the mark is an Ed25519 signature.", "status": "DESIGNED",
               "sources": ["https://www.unesco.org/en/memory-world/ancient-naxi-dongba-literature-manuscripts"]},
    "CUE": {"inspiration": "Dongba manuscripts are mnemonic: glyphs record keywords and the priest recites the full "
            "chant from memory (keyword-based narration).", "status": "SOURCE_BACKED",
            "sources": ["https://doi.org/10.1177/25138502251338861", "https://www.endangeredalphabets.net/alphabets/naxi/"]},
    "PRIVATE": {"inspiration": "'can only be read by them' — UNESCO nomination on Dongba literature and its priests.",
                "status": "SOURCE_BACKED",
                "sources": ["https://media.unesco.org/sites/default/files/webform/mow001/chinaancientnaxidongbaliteraturemanuscripts.pdf"]},
    "SECTION": {"inspiration": "Maya glyph blocks: roughly square clusters, each a noun or verb phrase, read in paired "
              "columns; a SECTION is a stored run of logoforms.", "status": "SOURCE_BACKED",
              "sources": ["https://research.famsi.org/mdp/mdp_briefintro.html", "https://en.wikipedia.org/wiki/Maya_script"]},
    "CARTOUCHE": {"inspiration": "Maya day-sign cartouche — a determinative frame that says 'this is a day name'; here it says "
                  "'this glyph stands for a stored block'.", "status": "SOURCE_BACKED",
                  "sources": ["https://research.famsi.org/mdp/mdp_briefintro.html"]},
    "SUBST": {"inspiration": "Maya substitution: one word written as a logogram, logogram + syllables, or syllables only "
              "(B'ALAM / b'a-B'ALAM / b'a-la-m(a)); head variants and full-figure forms of the same sign.",
              "status": "SOURCE_BACKED", "sources": ["https://en.wikipedia.org/wiki/Maya_script",
                                                     "https://www.famsi.org/mayawriting/calvin/glyph_guide.pdf"]},
    "PHON": {"inspiration": "Maya CV syllabograms used as phonetic complements to fix a logogram's reading "
             "(like Japanese furigana); here: body sent in the RebusEngine syllabary.", "status": "SOURCE_BACKED",
             "sources": ["https://research.famsi.org/mdp/mdp_briefintro.html", "https://doi.org/10.36447/estudios2021.v41.art9"]},
    "gear:ToneActuator": {"inspiration": "Mandarin lexical tones (Chao 55/35/214/51 + neutral) marked in pinyin by ˉ ˊ ˇ ˋ.",
                          "status": "SOURCE_BACKED", "sources": ["http://assets.cambridge.org/97805216/03980/excerpt/9780521603980_excerpt.htm"]},
    "gear:RebusEngine": {"inspiration": "rebus → phonograms in cuneiform; Naxi Geba syllabary annotating Dongba; "
                         "bouba/kiki for onset choice (Ćwiek et al. 2021, 25 languages).", "status": "SOURCE_BACKED",
                         "sources": ["https://doi.org/10.1017/9780511842788", "https://www.omniglot.com/writing/naxi.htm",
                                     "https://royalsocietypublishing.org/doi/10.1098/rstb.2020.0390"]},
    "gear:PolyvalenceDial": {"inspiration": "cuneiform polyphony: one sign, many readings (DU = du, gen, gub, tum₂); "
                             "a Hittite-syllabary sign with 22–26 values.", "status": "SOURCE_BACKED",
                             "sources": ["https://etcsl.orinst.ox.ac.uk/edition2/pdf/transliterationprinciples.pdf",
                                         "https://journals.uni-lj.si/ala/article/download/2602/2780/0"]},
    "gear:PriestGate": {"inspiration": "~60 living Dongba could read the script (Omniglot); 15+ years to proficiency.",
                        "status": "SOURCE_BACKED", "sources": ["https://www.omniglot.com/writing/naxi.htm"]},
    "gear:BeliefFrameShield": {"inspiration": "cross-cultural lie judgement drops to chance (Bond et al. 1990; Bond & Atoum "
                               "2000): cue codes are culture-specific. Design analogue only; polygraph validity is weak "
                               "for everyone (NRC 2003).", "status": "DESIGNED",
                               "sources": ["https://www.researchgate.net/publication/281717384_Cross-Cultural_Deception_Detection",
                                           "https://www.nationalacademies.org/read/10420/chapter/10"]},
    "gear:HarmonicMap": {"inspiration": "metaphor only. No evidence that cuneiform/Dongba/Chinese sign SHAPES resonate with "
                         "their sounds; phonetic values came from rebus, not acoustics. Hangul is the one script whose "
                         "letter shapes were designed from articulators (1446).", "status": "UNVERIFIED",
                         "sources": ["https://en.wikipedia.org/wiki/Origin_of_Hangul"]},
}
CORRECTIONS = [
    {"claim": "我 wǒ (I/we) = three ticks of rice over a field line", "status": "DISPROVEN",
     "finding": "oracle-bone 我 draws a long-handled toothed weapon (halberd/saw); its use as 'I' is a sound loan, unrelated to the picture.",
     "sources": ["https://jiagu.ca/glyph/halberdi.html"]},
    {"claim": "人 rén (person) = the /\\ roof of a home", "status": "DISPROVEN",
     "finding": "oracle-bone 人 is a standing person in profile (body + one arm); the roof component is 宀, a different sign.",
     "sources": ["https://jiagu.ca/glyph/person.html"]},
    {"claim": "家 jiā (home) = rice / fields / people under a roof", "status": "DISPROVEN",
     "finding": "家 is roof 宀 over a pig (豕; earlier a phonetic 'male pig' component). Why a pig is debated: livestock kept "
                "under the house, or a sacrificial pig in an ancestral temple. The user's deeper point — daily life shaped the "
                "signs — fits this etymology well.", "sources": ["https://jiagu.ca/glyph/home.html", "https://en.wiktionary.org/wiki/%E5%AE%B6"]},
    {"claim": "Mandarin speakers sound angry because of tones", "status": "UNVERIFIED",
     "finding": "single-word tone utterances show wider F0 range in Mandarin, but read prose shows similar ranges to English "
                "(Keating & Kuo 2012); in emotional speech English expands pitch range MORE than Mandarin. The 'angry' "
                "impression is an outsider misreading of lexical pitch as emotional prosody — itself a design lesson.",
     "sources": ["https://doi.org/10.1121/1.4730893", "https://www.mdpi.com/2076-3417/8/12/2629"]},
    {"claim": "polygraphs fail on Arabic speakers / Muslims because language and religion rewired their brains", "status": "UNVERIFIED",
     "finding": "no study found supports this. Polygraph accuracy is limited for all populations (NRC 2003). What IS measured: "
                "deception cues are culture-dependent (Taylor et al. 2017; Leal et al. 2018) and cross-cultural human judges fall "
                "to chance. The lesson: a detector trained on one frame misreads another.",
     "sources": ["https://www.nationalacademies.org/read/10420/chapter/10", "https://doi.org/10.1111/lcrp.12131",
                 "https://journals.plos.org/plosone/article?id=10.1371%2Fjournal.pone.0310384"]},
]


# ================================================================== outsider trial (measured, not claimed)
def outsider_trial(n: int = 200, seed: int = 7) -> dict:
    """Veil n lexicon glyphs with a throwaway key; measure insider, outsider (public script, no key), wrong-key and
    tamper outcomes. Reported numbers are what this run measured."""
    import random
    rng = random.Random(seed)
    lex = [GL.parse(e["text"]) for e in GL.generate_lexicon()]
    master, other = bytes(rng.getrandbits(8) for _ in range(32)), bytes(rng.getrandbits(8) for _ in range(32))
    ins = PriestGate(master).issue("AXIOS")
    wrong = PriestGate(other).issue("AXIOS")
    sample = [lex[rng.randrange(len(lex))] for _ in range(n)]
    c = {"insider_exact": 0, "insider_tone": 0, "outsider_exact": 0, "outsider_well_typed": 0, "outsider_tone_right": 0,
         "wrong_key_rejected": 0, "tamper_rejected": 0}
    agree = tot = 0
    for i, g in enumerate(sample):
        t = rng.choice(list(TONES))
        s = veil(g, t, ins, nonce=struct.pack(">Q", rng.getrandbits(64)))
        u = unveil(s, ins)
        c["insider_exact"] += u["text"] == GL.serialize(g)
        c["insider_tone"] += u["tone"] == t
        o = outsider_read(s)
        c["outsider_exact"] += o["text"] == GL.serialize(g)
        c["outsider_well_typed"] += o["well_typed"]
        c["outsider_tone_right"] += o["tone"] == t
        truth = sorted(GL.radical_set(g))
        seen = re.findall(r"\??[A-Z0-9_]+", o["text"])
        agree += len(set(truth) & set(seen))
        tot += len(truth)
        try:
            unveil(s, wrong)
        except PrivateError:
            c["wrong_key_rejected"] += 1
        body = list(s.split("·")[1])
        j = rng.randrange(len(body))
        if unicodedata.combining(body[j]):
            j = 0
        body[j] = chr(0xE000 + ((ord(body[j]) - 0xE000) ^ 1))
        try:
            unveil("·".join([s.split("·")[0], "".join(body)] + s.split("·")[2:]), ins)
        except (PrivateError, GL.GlyphError, IndexError, KeyError):
            c["tamper_rejected"] += 1
    rates = {k: round(v / n, 4) for k, v in c.items()}
    return {"n": n, "seed": seed, "counts": c, "rates": rates, "outsider_radical_recall": round(agree / max(1, tot), 4),
            "chance_tone": 0.2, "label": "TESTED (synthetic, deterministic outsider model = full public script, no key)"}


# ================================================================== AXIOS // GLYPH :: <PRIVATE VERB> …
PRIVATE_VERBS = ("VEIL", "UNVEIL", "SEAL", "UNSEAL", "SPEAK", "LISTEN", "TONE", "OUTSIDER", "SHIELD", "ATTEST", "TRIAL", "ANCHORS")


def private_cmd(target: str, agent: str = "AXIOS", master: Optional[bytes] = None) -> dict:
    verb, _, rest = target.strip().partition(" ")
    verb, rest = verb.upper(), rest.strip()
    master = load_master() if master is None else master
    ring = PriestGate(master).issue(agent)
    head = {"command": f"AXIOS // GLYPH :: {verb}", "credit": CREDIT, "version": VERSION, "agent": agent, "role": ring.role,
            "keyed": master is not None}
    nokey = {"result": "NO FAMILY KEY", "hint": "run: python3 glyph_private.py keygen (writes /workspace/accounts/axioglyph/master.key, 0600)"}

    def tone_glyph(x):
        t, _, gtxt = x.partition(" ")
        return tone_of(t), GL.parse(gtxt.strip())
    if verb == "TONE":
        g = GL.parse(rest)
        return {**head, "glyph": GL.serialize(g), "readings": [tone_reading(g, t) for t in (1, 2, 3, 4, 0)], "svg": tone_svg(g, 1, 192)}
    if verb == "SPEAK":
        t, g = tone_glyph(rest)
        out = {**head, "glyph": GL.serialize(g), "tone": TONES[t].act, "public": speak(g, t), "svg": tone_svg(g, t, 192)}
        if ring.can("veil"):
            out["private"] = speak(g, t, ring)
        return out
    if verb == "LISTEN":
        try:
            g, t = listen(rest, ring if ring.can("veil") else None)
            return {**head, "heard_with": "private" if ring.can("veil") else "public", "glyph": GL.serialize(g), **tone_reading(g, t),
                    "svg": tone_svg(g, t, 192)}
        except (PrivateError, GL.GlyphError) as e:
            if ring.can("veil"):
                g, t = listen(rest, None)
                return {**head, "heard_with": "public", "glyph": GL.serialize(g), **tone_reading(g, t)}
            raise e
    if verb == "OUTSIDER":
        o = outsider_read(rest)
        return {**head, **o, **({"svg": tone_svg(GL.parse(o["text"]), o["tone"], 192)} if o["well_typed"] else {})}
    if verb == "SHIELD":
        return {**head, **inspect_text(rest)}
    if verb == "TRIAL":
        return {**head, **outsider_trial()}
    if verb == "ANCHORS":
        return {**head, "anchors": CULTURE_ANCHORS, "corrections": CORRECTIONS}
    if not ring.can("veil"):
        return {**head, **nokey} if master is None else {**head, "result": f"PriestGate: {agent} is '{ring.role}'"}
    if verb in ("VEIL", "SEAL"):
        t, g = tone_glyph(rest)
        s = (veil if verb == "VEIL" else seal)(g, t, ring)
        return {**head, "glyph": GL.serialize(g), "tone": TONES[t].act, "stream": s, "bytes": len(s.encode()), "svg": tone_svg(g, t, 192),
                **({"outsider_reading": outsider_read(s)} if verb == "VEIL" else {})}
    if verb in ("UNVEIL", "UNSEAL"):
        u = (unveil if verb == "UNVEIL" else unseal)(rest, ring)
        g = u.pop("glyph")
        return {**head, **u, "svg": tone_svg(g, u["tone"], 192)}
    if verb == "ATTEST":
        op, tgt, scope = (rest.split() + ["", "", ""])[:3]
        if not ring.can("attest"):
            return {**head, "result": f"PriestGate: {agent} is '{ring.role}' and cannot attest"}
        return {**head, "token": attest(ring, op, tgt, scope), "bound": {"op": op, "target": tgt, "scope": scope}, "ttl_s": 900}
    raise PrivateError(f"unknown private verb {verb}")


# ================================================================== deliverables
SAMPLES = [
    ("fee-lapse signature", "DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN]", "QUESTION"),
    ("sister patents", "HYPOTHESIS([LAPSE/PATENT]~KIN~[LAPSE/PATENT])", "HYPOTHESIS"),
    ("injection caught", "UNVERIFIED[INJECT/PROMPT+SITE]", "DENY"),
    ("priest attestation", "IMPLEMENTED[ATTEST/AGENT+SCOPE^PRIVATE]", "ASSERT"),
    ("treaty breach", "OBSERVED[OVERREACH/AGENT+SCOPE]", "ASSERT"),
    ("mnemonic cue", "[CUE/DOC^PRIVATE]", "RITUAL"),
    ("blocked engine", "OBSERVED[BLOCK/ENGINE]", "ASSERT"),
    ("contradiction", "[CONTRA/PATENT]", "QUESTION"),
]


def _decoy_example(g, t, ring, tries: int = 200):
    for i in range(tries):
        s = veil(g, t, ring, nonce=struct.pack(">Q", 0xA5A5 + i))
        o = outsider_read(s)
        if o["well_typed"]:
            return s, o, i + 1
    s = veil(g, t, ring, nonce=struct.pack(">Q", 0xA5A5))
    return s, outsider_read(s), None


def write_private_deliverables(out: Path, master: Optional[bytes] = None) -> dict:
    """Sample glyphs (insider vs outsider), tone sheets, contour WAVs, contact sheet, trial, anchors. Uses a
    DEMONSTRATION key derived from a fixed public label — never the family master — so the samples are reproducible
    and leak nothing about real traffic."""
    from PIL import Image, ImageDraw, ImageFont
    out = Path(out)
    for d in ("samples", "tones", "wav"):
        (out / d).mkdir(parents=True, exist_ok=True)
    demo_master = master or hashlib.sha256(b"axioglyph-x1 public demonstration key - not a secret").digest()
    pri = PriestGate(demo_master).issue("AXIOS")
    rows = []
    for name, text, tone in SAMPLES:
        g, t = GL.parse(text), tone_of(tone)
        slug = re.sub(r"[^a-z0-9]+", "-", name)
        s, o, tries = _decoy_example(g, t, pri)
        (out / "samples" / f"{slug}.insider.svg").write_text(tone_svg(g, t, 192, title=text))
        if o["well_typed"]:
            og = GL.parse(o["text"])
            (out / "samples" / f"{slug}.outsider.svg").write_text(tone_svg(og, o["tone"], 192, title=o["text"]))
        render_tone_wav(g, t, out / "wav" / f"{slug}.wav")
        rows.append({"name": name, "glyph": text, "tone": TONES[t].act, "mark": TONES[t].mark,
                     "reading": tone_reading(g, t)["reading"], "spoken_public": speak(g, t), "spoken_private_demo": speak(g, t, pri),
                     "stream": s, "outsider": o, "decoy_nonce_tries": tries})
    g0 = GL.parse(SAMPLES[0][1])
    for tn in (1, 2, 3, 4, 0):
        (out / "tones" / f"tone{tn}-{TONES[tn].act.lower()}.svg").write_text(tone_svg(g0, tn, 160, title=TONES[tn].act))
    (out / "radicals_x.svg").write_text(GL.radical_sheet_svg())
    # contact sheet (PNG): insider glyph + tone contour | outsider decoy reading | labels
    cell, W = 200, 1500
    H = 70 + cell * len(rows)
    img = Image.new("RGB", (W, H), (8, 10, 16))
    dr = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 12)
    except OSError:
        font = small = ImageFont.load_default()
    dr.text((20, 18), "AXIOGLYPH-X contact sheet — insider reading (tone contour above) | outsider decoy reading (public script, no key)",
            fill=(230, 232, 240), font=font)
    dr.text((20, 42), "demo key (public label) · decoys shown are the well-typed ones (most outsider readings are ill-typed) · tones are speech acts, not evidence",
            fill=(140, 150, 170), font=small)
    tmp = out / ".tmp"
    tmp.mkdir(exist_ok=True)

    def paste_glyph(g, tn, x, y, color_line=(255, 210, 122)):
        GL.to_png(g, tmp / "g.png", size=150)
        im = Image.open(tmp / "g.png").convert("RGB")
        img.paste(im, (x, y + 30))
        pts = _CHAO[tn]
        xs = np.linspace(x + 40, x + 110, len(pts))
        ys = [y + 26 - (lv - 1) * 5 for lv in pts]
        dr.line(list(zip(xs, ys)), fill=color_line, width=3)
    for i, r in enumerate(rows):
        y = 70 + i * cell
        paste_glyph(GL.parse(r["glyph"]), tone_of(r["tone"]), 20, y)
        if r["outsider"]["well_typed"]:
            paste_glyph(GL.parse(r["outsider"]["text"]), r["outsider"]["tone"], 200, y, (240, 120, 96))
        tx = 380
        dr.text((tx, y + 10), f"{r['name']}  [{r['mark']} {r['tone']}]", fill=(230, 232, 240), font=font)
        lines = [f"insider:   {r['glyph']}", f"reads:     {r['reading'][:110]}", f"say public:  {r['spoken_public']}",
                 f"say private: {r['spoken_private_demo']}", f"outsider:  {r['outsider']['text']}  [{r['outsider']['act']}]",
                 f"           {r['outsider']['gloss'][:110]}"]
        for k, ln in enumerate(lines):
            dr.text((tx, y + 36 + k * 19), ln, fill=(180, 190, 205) if k != 4 else (240, 150, 120), font=small)
    img.save(out / "contact_sheet.png")
    for f in tmp.iterdir():
        f.unlink()
    tmp.rmdir()
    trial = outsider_trial()
    (out / "samples.json").write_text(json.dumps(rows, indent=2, ensure_ascii=False))
    (out / "outsider_trial.json").write_text(json.dumps(trial, indent=2))
    (out / "culture_anchors.json").write_text(json.dumps({"anchors": CULTURE_ANCHORS, "corrections": CORRECTIONS}, indent=2, ensure_ascii=False))
    (out / "syllabary_public.json").write_text(json.dumps(PUBLIC_SYLLABARY, indent=2))
    return {"out": str(out), "samples": len(rows), "trial": trial["rates"], "contact_sheet": str(out / "contact_sheet.png")}


# ================================================================== CLI
def main(argv=None) -> int:
    import argparse
    ap = argparse.ArgumentParser(prog="glyph_private")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("keygen")
    sub.add_parser("trial")
    dp = sub.add_parser("deliverables")
    dp.add_argument("--out", type=Path, default=Path("/workspace/deliverables/truth-lens/glyphs-private"))
    a = ap.parse_args(argv)
    if a.cmd == "keygen":
        print(f"master key written: {keygen()} (0600; never commit)")
    elif a.cmd == "trial":
        print(json.dumps(outsider_trial(), indent=2))
    elif a.cmd == "deliverables":
        print(json.dumps(write_private_deliverables(a.out), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
