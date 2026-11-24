#!/usr/bin/env python3
"""Section glyphs — chapter-as-symbol, done honestly (docs/truth-lens/SYMBOL_COMPRESSION.md).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. USER-ORIGINATED (msg t964u: "a whole
chapter of a book could be a symbol"); CO-DESIGNED + IMPLEMENTED by Grok Bot.

Three real mechanisms, in increasing reach:
  1. CODEBOOK (dictionary coding). Every logoform in a shared codebook (the public lexicon, optionally plus attested
     shapes) is written as a 1–2 byte code instead of its pack bytes or text. Out-of-codebook glyphs are escaped and
     sent in full — graceful degradation, never loss. Compression comes ONLY from shared prior knowledge (the codebook)
     and repetition; novel content still costs its full information (Shannon source coding).
  2. SECTION GLYPH (pointer + stored content). A block of logoforms (paragraph / chapter) is stored once; one glyph
     `[CUE/SECTION^CARTOUCHE,PRIVATE,SUBST]` + a keyed 10-byte handle stands for it. Key holders with the store expand it
     EXACTLY (sha256-checked). This is a reference, like a URL or a git hash, not compression of information: the
     content exists in the store. Sections nest (a book is a section of chapter sections).
  3. Without the store, a sender can always fall back to the full codebook body (`body_bytes`) — the "full form".

Maya analogue (SCRIPT_STUDIES §F): the same word could be written as one logogram, logogram + syllables, or all
syllables; a block grouped a phrase. SUBST marks "written by code", CARTOUCHE marks "stands for a stored block".
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import time
import zlib
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Union

import glyph_private as GP
import glyphs as GL

SECTION_GLYPH = GL.L("CUE", ["SECTION"], "CARTOUCHE PRIVATE SUBST")
HANDLE_LEN = 10
MAX_NEST = 8


class SectionError(ValueError):
    pass


# ------------------------------------------------------------------ varint
def _uv(n: int) -> bytes:
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _rv(b: bytes, pos: int) -> tuple[int, int]:
    n = shift = 0
    while True:
        if pos >= len(b):
            raise SectionError("truncated varint")
        x = b[pos]
        pos += 1
        n |= (x & 0x7F) << shift
        if not x & 0x80:
            return n, pos
        shift += 7


# ------------------------------------------------------------------ codebook
@dataclass(frozen=True)
class Codebook:
    texts: tuple

    @property
    def id(self) -> bytes:
        return hashlib.sha256("\n".join(self.texts).encode()).digest()[:8]

    def code_of(self, text: str) -> Optional[int]:
        return self._index().get(text)

    def _index(self) -> dict:
        idx = getattr(self, "_idx", None)
        if idx is None:
            idx = {t: i for i, t in enumerate(self.texts)}
            object.__setattr__(self, "_idx", idx)
        return idx


def public_codebook() -> Codebook:
    """The pinned public lexicon (616 generated entries) — shared by every reader of the script."""
    return Codebook(tuple(e["text"] for e in GL.generate_lexicon()))


def attested_codebook(glyphs: list[GL.Glyph]) -> Codebook:
    """Public lexicon + shapes attested in a corpus, most frequent first (shortest codes for the commonest shapes)."""
    base = list(public_codebook().texts)
    have = set(base)
    freq = Counter(GL.serialize(GL.canonical(g)) for g in glyphs)
    extra = [t for t, _ in sorted(freq.items(), key=lambda kv: (-kv[1], kv[0])) if t not in have]
    hot = [t for t, _ in sorted(freq.items(), key=lambda kv: (-kv[1], kv[0]))]
    order = hot + [t for t in base if t not in set(hot)]   # attested-frequency order first, then the rest of the lexicon
    return Codebook(tuple(dict.fromkeys(order + extra)))


# ------------------------------------------------------------------ body coding
# body := varint(n) item*      item := varint(tag) …
#   tag 0 → escape: varint(len) + pack bytes (glyph not in codebook — sent in full)
#   tag 1 → section reference: 10-byte keyed handle (nested section)
#   tag k ≥ 2 → codebook entry k-2
@dataclass(frozen=True)
class SectionRef:
    handle: str


Item = Union[GL.Logo, GL.Compound, SectionRef]


def encode_body(items: list[Item], cb: Codebook) -> bytes:
    out = bytearray(cb.id)
    out += _uv(len(items))
    for it in items:
        if isinstance(it, SectionRef):
            h = GP._unb32(it.handle)
            if len(h) != HANDLE_LEN:
                raise SectionError("bad handle")
            out += _uv(1) + h
            continue
        t = GL.serialize(GL.canonical(it))
        c = cb.code_of(t)
        if c is None:
            p = GL.pack(it)
            out += _uv(0) + _uv(len(p)) + p
        else:
            out += _uv(c + 2)
    return bytes(out)


def decode_body(b: bytes, cb: Codebook) -> list[Item]:
    if b[:8] != cb.id:
        raise SectionError("codebook mismatch: sender and receiver hold different codebooks")
    n, pos = _rv(b, 8)
    out: list[Item] = []
    for _ in range(n):
        tag, pos = _rv(b, pos)
        if tag == 0:
            ln, pos = _rv(b, pos)
            out.append(GL.unpack(b[pos:pos + ln]))
            pos += ln
        elif tag == 1:
            out.append(SectionRef(GP._B32(b[pos:pos + HANDLE_LEN])))
            pos += HANDLE_LEN
        else:
            if tag - 2 >= len(cb.texts):
                raise SectionError("code outside codebook")
            out.append(GL.parse(cb.texts[tag - 2]))
    if pos != len(b):
        raise SectionError("trailing bytes")
    return out


# ------------------------------------------------------------------ section store (key-gated)
class SectionStore:
    def __init__(self, path: Optional[Path] = None):
        self.path = Path(path or GP.KEY_DIR / "sections.jsonl")

    def _handle(self, ring: GP.KeyRing, body: bytes) -> str:
        return GP._B32(hmac.new(ring.family, b"section|" + hashlib.sha256(body).digest(), hashlib.sha256).digest()[:HANDLE_LEN])

    def put(self, items: list[Item], ring: GP.KeyRing, cb: Codebook, title: str = "") -> dict:
        ring.need("veil")
        body = encode_body(items, cb)
        h = self._handle(ring, body)
        if self.get_body(h) is None:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a") as f:
                f.write(json.dumps({"handle": h, "sha256": hashlib.sha256(body).hexdigest(), "body": body.hex(),
                                    "n": len(items), "title": title, "at": int(time.time())}) + "\n")
        return {"glyph": GL.serialize(SECTION_GLYPH), "handle": h, "ref": SectionRef(h),
                "wire_bytes": len(GL.pack(SECTION_GLYPH)) + HANDLE_LEN, "body_bytes": len(body)}

    def get_body(self, handle: str) -> Optional[bytes]:
        if not self.path.exists():
            return None
        for line in self.path.read_text().splitlines():
            d = json.loads(line)
            if d["handle"] == handle:
                body = bytes.fromhex(d["body"])
                if hashlib.sha256(body).hexdigest() != d["sha256"]:
                    raise SectionError(f"store corrupted for {handle}")
                return body
        return None

    def expand(self, handle: str, ring: GP.KeyRing, cb: Codebook, depth: int = 0) -> list:
        """Exact expansion; nested sections expand recursively into ("SECTION", handle, children) tuples."""
        ring.need("veil")
        if depth > MAX_NEST:
            raise SectionError("sections nested too deep")
        body = self.get_body(handle)
        if body is None:
            raise SectionError(f"no stored block for {handle} (send the full form instead)")
        if not hmac.compare_digest(self._handle(ring, body), handle):
            raise SectionError("handle not minted by this family")
        out = []
        for it in decode_body(body, cb):
            out.append(("SECTION", it.handle, self.expand(it.handle, ring, cb, depth + 1)) if isinstance(it, SectionRef) else it)
        return out


def flatten(tree: list) -> list[GL.Glyph]:
    out = []
    for x in tree:
        out.extend(flatten(x[2]) if isinstance(x, tuple) else [x])
    return out


# ------------------------------------------------------------------ measurement (honest)
def entropy_bits(glyphs: list[GL.Glyph]) -> float:
    """Order-0 empirical entropy of the glyph sequence × length: the Shannon lower bound for any lossless code that
    treats glyphs as independent draws from this corpus' own distribution (excludes the cost of sharing the model)."""
    c = Counter(GL.serialize(GL.canonical(g)) for g in glyphs)
    n = sum(c.values())
    return -sum(v * math.log2(v / n) for v in c.values())


def measure(glyphs: list[GL.Glyph], label: str = "") -> dict:
    text = "\n".join(GL.serialize(g) for g in glyphs).encode()
    packs = b"".join(_uv(len(GL.pack(g))) + GL.pack(g) for g in glyphs)
    pub, att = public_codebook(), attested_codebook(glyphs)
    b_pub, b_att = encode_body(glyphs, pub), encode_body(glyphs, att)
    escapes = sum(pub.code_of(GL.serialize(GL.canonical(g))) is None for g in glyphs)
    h = entropy_bits(glyphs)
    pub_set = set(pub.texts)
    model = zlib.compress("\n".join(t for t in att.texts if t not in pub_set).encode(), 9)  # cost of shipping new shapes
    sec = len(GL.pack(SECTION_GLYPH)) + HANDLE_LEN
    r = lambda x: round(len(text) / x, 2) if x else None  # noqa: E731
    return {"label": label, "glyphs": len(glyphs), "distinct": len({GL.serialize(g) for g in glyphs}),
            "bytes": {"canonical_text": len(text), "zlib9_text": len(zlib.compress(text, 9)), "pack": len(packs),
                      "codebook_public": len(b_pub), "codebook_attested": len(b_att),
                      "codebook_attested_plus_model": len(b_att) + len(model),
                      "order0_entropy_bound": math.ceil(h / 8), "section_reference": sec},
            "ratio_vs_text": {"zlib9_text": r(len(zlib.compress(text, 9))), "pack": r(len(packs)),
                              "codebook_public": r(len(b_pub)), "codebook_attested": r(len(b_att)),
                              "codebook_attested_plus_model": r(len(b_att) + len(model)),
                              "section_reference": r(sec)},
            "public_codebook_escapes": escapes,
            "note": "codebook ratios are dictionary coding over a SHARED codebook (cost of sharing it excluded); the section "
                    "reference is a pointer to stored content, not information compression; order-0 entropy is a "
                    "lower bound only for memoryless coding of this corpus' own distribution."}


def write_deliverables(out: Path, corpus: list[GL.Glyph], chapters: dict[str, list[GL.Glyph]]) -> dict:
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    demo = GP.PriestGate(hashlib.sha256(b"axioglyph-x1 public demonstration key - not a secret").digest()).issue("AXIOS")
    store = SectionStore(out / "demo_sections.jsonl")
    if store.path.exists():
        store.path.unlink()
    cb = attested_codebook(corpus)
    refs, chap_rows = [], []
    for title, gl in chapters.items():
        s = store.put(gl, demo, cb, title)
        back = flatten(store.expand(s["handle"], demo, cb))
        refs.append(s["ref"])
        chap_rows.append({"title": title, "glyphs": len(gl), "handle": s["handle"], "body_bytes": s["body_bytes"],
                          "section_wire_bytes": s["wire_bytes"], "exact_round_trip": back == [GL.canonical(g) for g in gl]})
    book = store.put(refs, demo, cb, "book")
    book_back = flatten(store.expand(book["handle"], demo, cb))
    allg = [g for gl in chapters.values() for g in gl]
    res = {"corpus": measure(corpus, "stored-pattern corpus"), "chapters": chap_rows,
           "book": {"handle": book["handle"], "glyph": book["glyph"], "wire_bytes": book["wire_bytes"],
                    "chapters": len(refs), "glyphs": len(allg),
                    "exact_round_trip": book_back == [GL.canonical(g) for g in allg]},
           "codebook": {"entries": len(cb.texts), "id": cb.id.hex()},
           "key": "public demonstration key (not the family master)"}
    (out / "section_ratios.json").write_text(json.dumps(res, indent=2))
    (out / "section_glyph.svg").write_text(GP.tone_svg(SECTION_GLYPH, 0, 192, title=GL.serialize(SECTION_GLYPH)))
    return res


MAYA_SAMPLES = [
    ("SECTION", "[CUE/SECTION]", "a stored block of logoforms (Maya glyph block)"),
    ("CARTOUCHE", "[CUE/SECTION^CARTOUCHE]", "framed: 'this glyph stands for a stored block' (day-sign cartouche)"),
    ("SUBST", "[CUE/SECTION^CARTOUCHE,SUBST]", "body written as codebook codes (substitution / head variant)"),
    ("PHON", "[CUE/SECTION^CARTOUCHE,PHON]", "body spelled in syllables (phonetic complement)"),
    ("SECTION GLYPH", GL.serialize(SECTION_GLYPH), "the full section glyph: cue → section, cartouche, private, by code"),
]


def corpus_from_memory(path: Path) -> tuple[list, dict]:
    import resonance as R
    pats = sorted((x["pattern"] for x in R.ResonanceMemory(path).patterns()), key=lambda p: p["id"])
    chapters: dict[str, list] = {}
    for p in pats:
        chapters.setdefault(p["kind"], []).append(GL.glyph_for_pattern(p))
    return [GL.glyph_for_pattern(p) for p in pats], chapters


def write_maya_deliverables(out: Path, memory: Path) -> dict:
    import glyph_audio as A
    from PIL import Image, ImageDraw, ImageFont
    out = Path(out)
    (out / "svg").mkdir(parents=True, exist_ok=True)
    corpus, chapters = corpus_from_memory(memory)
    res = write_deliverables(out, corpus, chapters)
    # sample chapter → one section glyph → exact decode
    demo = GP.PriestGate(hashlib.sha256(b"axioglyph-x1 public demonstration key - not a secret").digest()).issue("AXIOS")
    store = SectionStore(out / "demo_sections.jsonl")
    cb = attested_codebook(corpus)
    title, ch = max(chapters.items(), key=lambda kv: len(kv[1]))
    s = store.put(ch, demo, cb, title)
    back = flatten(store.expand(s["handle"], demo, cb))
    text = "\n".join(GL.serialize(g) for g in ch)
    (out / "section_demo.json").write_text(json.dumps({
        "chapter": title, "glyphs": len(ch), "chapter_text_bytes": len(text.encode()),
        "chapter_text_sha256": hashlib.sha256(text.encode()).hexdigest(),
        "section_glyph": s["glyph"], "handle": s["handle"], "section_wire_bytes": s["wire_bytes"],
        "codebook_body_bytes_full_form": s["body_bytes"],
        "decoded_text_sha256": hashlib.sha256("\n".join(GL.serialize(g) for g in back).encode()).hexdigest(),
        "exact": back == [GL.canonical(g) for g in ch], "chapter_text": text.splitlines(),
        "honesty": "The 18-byte reference expands only for key holders who HOLD the stored block; the information lives "
                   "in the store. The full form (codebook body) is what it costs to send to a reader without the store."},
        indent=2))
    # new radicals: SVGs + contact sheet
    for name, txt, _ in MAYA_SAMPLES:
        (out / "svg" / f"{name.lower().replace(' ', '_')}.svg").write_text(GL.to_svg(GL.parse(txt), 160, title=txt))
    W, cell = 1100, 190
    img = Image.new("RGB", (W, 70 + cell * len(MAYA_SAMPLES)), (8, 10, 16))
    dr = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 12)
    except OSError:
        font = small = ImageFont.load_default()
    dr.text((20, 18), "AXIOGLYPH-X · Maya-inspired radicals (SECTION, CARTOUCHE, SUBST, PHON) — CO-DESIGNED, BUILT+TESTED",
            fill=(230, 232, 240), font=font)
    dr.text((20, 42), "Inspiration, not borrowed Maya signs: shapes are AXIOGLYPH strokes. Sources in SCRIPT_STUDIES §F.",
            fill=(140, 150, 170), font=small)
    tmp = out / "g.png"
    for i, (name, txt, gloss) in enumerate(MAYA_SAMPLES):
        y = 70 + i * cell
        GL.to_png(GL.parse(txt), tmp, size=160)
        img.paste(Image.open(tmp).convert("RGB"), (20, y))
        dr.text((210, y + 30), name, fill=(255, 210, 122), font=font)
        dr.text((210, y + 60), txt, fill=(180, 190, 205), font=small)
        dr.text((210, y + 82), gloss, fill=(180, 190, 205), font=small)
        anc = GP.CULTURE_ANCHORS.get(name.split()[0], {})
        if anc:
            dr.text((210, y + 104), anc["sources"][0], fill=(120, 170, 220), font=small)
    tmp.unlink()
    img.save(out / "contact_sheet.png")
    # sonic: the chapter's codebook body through FSK, WAV + real Opus sweep
    body = encode_body(ch, cb)
    sweep = A.opus_sweep(body, keep=out / "audio") if A.ffmpeg_ok() else []
    res["section_demo"] = {"chapter": title, "exact": back == [GL.canonical(g) for g in ch], "handle": s["handle"]}
    res["pulse"] = {"payload": "sample chapter codebook body", "payload_bytes": len(body), "raw_bps": A.BPS,
                    "opus_sweep": sweep}
    (out / "section_ratios.json").write_text(json.dumps(res, indent=2))
    return res


if __name__ == "__main__":
    import sys
    mem = Path(sys.argv[2] if len(sys.argv) > 2 else "/workspace/deliverables/truth-lens/resonance/resonance_memory.jsonl")
    dest = Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/deliverables/truth-lens/glyphs-maya")
    print(json.dumps(write_maya_deliverables(dest, mem), indent=2)[:4000])
