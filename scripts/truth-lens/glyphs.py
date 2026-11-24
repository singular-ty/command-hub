#!/usr/bin/env python3
"""AXIOGLYPH — a compositional glyph script for the AXIOS / Truth Lens pattern memory.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Vision (S3v3n, 2026-11-23): an alien / AI hieroglyphic language built for speed. Atomic radicals
(morphemes) compose into logoforms the way Chinese characters compose from components, and the
shape of the language shapes how the system stores and matches its thoughts.

What this actually is (read docs/truth-lens/GLYPHS.md):
  * RADICALS — ~70 atomic morphemes for evidence/pattern primitives (claim, absence, contradiction,
    person, patent, money, time, edge-why, …). Each has a named feature vector; its strokes are a
    pure function of that vector (shared semantic feature = shared stroke). Not random doodles.
  * LOGOFORMS — radicals composed by a typed grammar: an evidence-state FRAME encloses HEAD
    predicates (left) acting on ARGUMENTS (right, which can be nested glyphs) with MODIFIERS
    (bottom band). COMPOUNDS join two glyphs with a RELATION radical (e.g. lapse ~KIN~ lapse).
  * Three spellings that round-trip exactly: canonical text, a compact binary pack (speed), and an
    IDS string (Unicode ideographic description operators + private-use code points).
  * GLYPH-SPACE MATCHING — role-tagged radical sets + stroke-feature sets, IDF-weighted Jaccard,
    a bitmask fast path and an inverted radical index. Shared radicals = related patterns.

Honest labels: this shapes REPRESENTATION and RETRIEVAL (what the matcher can see as related),
not consciousness. Tones/frequencies are a sonification metaphor of the radical features, not physics.
"""

from __future__ import annotations

import hashlib
import html
import json
import math
import re
import wave
from dataclasses import dataclass
from functools import lru_cache
from itertools import combinations
from pathlib import Path
from typing import Iterable, Optional, Union

import numpy as np

CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
SCRIPT_VERSION = "axioglyph-v1"
FAMILIES = ("STATE", "ENTITY", "PRED", "REL", "MOD")

# ------------------------------------------------------------------ semantic features → strokes
# Every semantic feature owns a fixed stroke in the unit cell (x right, y down). A radical's
# drawing is the union of its family spine + its feature strokes + ordinal serifs, so two
# radicals that share a meaning-bearing feature literally share a stroke.
FEATURES = ("animate", "official", "textual", "value", "spatial", "temporal", "terminal", "initial", "conflict",
            "link", "group", "measure", "hidden", "echo", "change", "machine", "negative")
FEATURE_STROKES: dict[str, list[tuple]] = {
    "animate":  [("circle", 0.5, 0.16, 0.11)],                                   # a head
    "official": [("line", 0.08, 0.04, 0.92, 0.04)],                              # roof bar (seal / authority)
    "textual":  [("line", 0.22, 0.34, 0.78, 0.34), ("line", 0.22, 0.46, 0.64, 0.46)],  # written lines
    "value":    [("line", 0.15, 0.62, 0.85, 0.62), ("line", 0.15, 0.74, 0.85, 0.74)],  # double bar (¥/$/=)
    "spatial":  [("line", 0.05, 0.97, 0.95, 0.97)],                              # ground line
    "temporal": [("arc", 0.5, 0.5, 0.44, -60, 60)],                              # right-hand arc (clock sweep)
    "terminal": [("line", 0.96, 0.08, 0.96, 0.92)],                              # right wall (an end)
    "initial":  [("line", 0.04, 0.08, 0.04, 0.92)],                              # left wall (a start)
    "conflict": [("line", 0.18, 0.18, 0.82, 0.82), ("line", 0.82, 0.18, 0.18, 0.82)],  # crossing X
    "link":     [("line", 0.04, 0.5, 0.96, 0.5)],                                # through bar
    "group":    [("dot", 0.3, 0.88, 0.055), ("dot", 0.7, 0.88, 0.055)],          # two members
    "measure":  [("line", 0.25, 0.84, 0.25, 0.97), ("line", 0.5, 0.84, 0.5, 0.97), ("line", 0.75, 0.84, 0.75, 0.97)],
    "hidden":   [("poly", ((0.42, 0.14), (0.12, 0.5), (0.42, 0.86)))],          # left chevron (occluded)
    "echo":     [("arc", 0.5, 0.5, 0.28, 120, 240)],                             # inner left arc (reflection)
    "change":   [("line", 0.14, 0.86, 0.86, 0.14), ("poly", ((0.62, 0.14), (0.86, 0.14), (0.86, 0.38)))],  # arrow
    "machine":  [("rect", 0.38, 0.38, 0.24, 0.24)],                              # box (a device / store)
    "negative": [("circle", 0.5, 0.5, 0.07)],                                    # hollow core; also draws dashed
}
SPINES = {
    "ENTITY": [("line", 0.5, 0.08, 0.5, 0.92)],                                   # stem: a thing
    "PRED":   [("poly", ((0.1, 0.92), (0.5, 0.08), (0.9, 0.92)))],               # roof: an act / predicate
    "REL":    [("wave", 0.04, 0.5, 0.96, 0.5, 0.12)],                             # wave: a relation
    "MOD":    [("dot", 0.5, 0.5, 0.08)],                                          # point: a modifier
    "STATE":  [],                                                                 # frames are drawn as enclosures
}
# ordinal serifs: 1-based ordinal within family, 4 bits → inward corner ticks (disambiguation, no meaning)
SERIFS = [("line", 0.0, 0.0, 0.12, 0.12), ("line", 1.0, 0.0, 0.88, 0.12), ("line", 1.0, 1.0, 0.88, 0.88), ("line", 0.0, 1.0, 0.12, 0.88)]


@dataclass(frozen=True)
class Radical:
    id: str
    family: str
    gloss: str
    features: frozenset
    ordinal: int
    index: int                    # global index (< 128: fits one byte in the pack codec)
    takes: tuple = ()             # PRED: entity radicals it accepts as arguments
    arity: tuple = (0, 0)         # PRED: (min, max) arguments
    ordered: bool = False         # PRED: argument order is meaningful (DRIFT from→to, CITE citer→cited)
    symmetric: bool = False       # REL: A~R~B == B~R~A
    group: str = ""               # MOD: exclusivity group
    frame: tuple = ()             # STATE: (shape, closure, ticks, dashed, slash, dots)
    tier: str = "core"            # "core" = axioglyph-v1 public lexicon; "ext" = AXIOGLYPH-X (GLYPHS_PRIVATE.md)

    @property
    def codepoint(self) -> int:
        return 0xE000 + self.index  # BMP private-use area


_E = frozenset
_RADICAL_SPECS: list[tuple] = [
    # STATE — kernel §7 evidence states, drawn as enclosing frames. frame=(shape, closure, ticks, dashed, slash, dots)
    ("OBSERVED", "STATE", "directly observed", _E({"spatial"}), {"frame": ("square", 4, 0, False, False, True)}),
    ("DOCUMENTED", "STATE", "a source states it", _E({"textual"}), {"frame": ("square", 4, 0, False, False, False)}),
    ("SOURCE_BACKED", "STATE", "supported by identifiable evidence", _E({"textual", "link"}), {"frame": ("square", 3, 0, False, False, False)}),
    ("IMPLEMENTED", "STATE", "built in software/system form", _E({"machine"}), {"frame": ("square", 4, 1, False, False, False)}),
    ("TESTED", "STATE", "tested with results", _E({"machine", "measure"}), {"frame": ("square", 4, 2, False, False, False)}),
    ("DEPLOYED", "STATE", "in operational use", _E({"machine", "spatial"}), {"frame": ("square", 4, 3, False, False, False)}),
    ("CORRELATED", "STATE", "facts align, causation not established", _E({"link"}), {"frame": ("circle", 300, 0, False, False, False)}),
    ("INFERRED", "STATE", "our reasoned reading", _E({"echo"}), {"frame": ("circle", 240, 0, False, False, False)}),
    ("HYPOTHESIS", "STATE", "possible explanation, needs testing", _E({"echo", "negative"}), {"frame": ("circle", 180, 0, True, False, False)}),
    ("UNVERIFIED_MECHANISM", "STATE", "mechanism proposed, not established", _E({"machine", "negative"}), {"frame": ("circle", 120, 1, True, False, False)}),
    ("UNVERIFIED", "STATE", "claim exists, support absent", _E({"negative"}), {"frame": ("circle", 120, 0, True, False, False)}),
    ("DISPROVEN", "STATE", "contradicted by evidence", _E({"conflict"}), {"frame": ("square", 4, 0, False, True, False)}),
    # ENTITY — the things patterns are about
    ("PERSON", "ENTITY", "person", _E({"animate"}), {}),
    ("ORG", "ENTITY", "organisation / company", _E({"animate", "group"}), {}),
    ("AGENCY", "ENTITY", "government agency", _E({"animate", "official"}), {}),
    ("PATENT", "ENTITY", "patent", _E({"official", "textual"}), {}),
    ("PAPER", "ENTITY", "paper / publication", _E({"textual"}), {}),
    ("FILING", "ENTITY", "filing / application", _E({"official", "textual", "initial"}), {}),
    ("MONEY", "ENTITY", "money / fee / award", _E({"value"}), {}),
    ("PLACE", "ENTITY", "place / jurisdiction", _E({"spatial"}), {}),
    ("SITE", "ENTITY", "web site / page", _E({"machine", "textual"}), {}),
    ("DOC", "ENTITY", "document / record", _E({"textual", "spatial"}), {}),
    ("TERM", "ENTITY", "term / phrase", _E({"textual", "echo"}), {}),
    ("CLAIM", "ENTITY", "claim / proposition", _E({"textual", "conflict"}), {}),
    ("EVENT", "ENTITY", "dated event", _E({"temporal"}), {}),
    ("ENGINE", "ENTITY", "search engine / tool", _E({"machine", "echo"}), {}),
    ("DATASET", "ENTITY", "dataset / registry", _E({"machine", "group"}), {}),
    ("ARCHIVE", "ENTITY", "archive capture (e.g. Wayback)", _E({"machine", "temporal"}), {}),
    ("PROGRAM", "ENTITY", "program / project", _E({"official", "group"}), {}),
    ("MATERIAL", "ENTITY", "material / substance", _E({"spatial", "value"}), {}),
    # PRED — what happened (heads)
    ("CONTRA", "PRED", "contradiction", _E({"conflict"}), {"takes": "PATENT FILING CLAIM DOC PAPER PERSON ORG AGENCY MONEY EVENT SITE PROGRAM", "arity": (1, 3)}),
    ("ABSENCE", "PRED", "expected but not observed (negative space)", _E({"negative"}), {"takes": "PATENT FILING MONEY DOC PAPER PERSON ORG AGENCY PLACE EVENT DATASET SITE ARCHIVE PROGRAM", "arity": (1, 3)}),
    ("GAP", "PRED", "timeline gap", _E({"temporal", "negative"}), {"takes": "PATENT PERSON ORG AGENCY FILING EVENT PROGRAM SITE", "arity": (1, 2)}),
    ("DRIFT", "PRED", "terminology drift", _E({"change", "textual"}), {"takes": "TERM", "arity": (1, 2), "ordered": True}),
    ("COOCCUR", "PRED", "co-occurrence motif", _E({"group", "link"}), {"takes": "PERSON ORG AGENCY PATENT MONEY PLACE PROGRAM PAPER", "arity": (2, 6)}),
    ("LAPSE", "PRED", "lapse / termination (e.g. unpaid fee)", _E({"terminal", "negative"}), {"takes": "PATENT FILING MONEY SITE PROGRAM", "arity": (1, 2)}),
    ("EXPIRY", "PRED", "stated end of term", _E({"terminal", "temporal"}), {"takes": "PATENT FILING SITE DOC PROGRAM", "arity": (1, 2)}),
    ("ORIGIN", "PRED", "origin / filing / first appearance", _E({"initial", "temporal"}), {"takes": "PATENT FILING ORG PAPER SITE MONEY TERM CLAIM PROGRAM", "arity": (1, 2)}),
    ("BLOCK", "PRED", "access blocked / refused", _E({"hidden", "machine"}), {"takes": "ENGINE SITE DATASET ARCHIVE", "arity": (1, 2)}),
    ("TAMPER", "PRED", "canary: operator ignored or flipped", _E({"hidden", "change"}), {"takes": "ENGINE SITE DOC", "arity": (1, 2)}),
    ("GRADE", "PRED", "claim graded", _E({"measure"}), {"takes": "CLAIM", "arity": (1, 1)}),
    ("CITE", "PRED", "citation", _E({"link", "textual"}), {"takes": "PATENT PAPER DOC", "arity": (1, 2), "ordered": True}),
    ("FUND", "PRED", "funding / award", _E({"value", "link"}), {"takes": "MONEY AGENCY ORG PROGRAM PERSON", "arity": (1, 3)}),
    ("RENAME", "PRED", "name variant / rename", _E({"change", "animate"}), {"takes": "PERSON ORG AGENCY PROGRAM", "arity": (1, 2)}),
    # REL — compound ligatures (edges)
    ("WHY", "REL", "because (an edge that states why)", _E({"link"}), {}),
    ("KIN", "REL", "sister / same family", _E({"group"}), {"symmetric": True}),
    ("SAME", "REL", "same entity (variant)", _E({"echo", "link"}), {"symmetric": True}),
    ("ECHO", "REL", "measured similarity (unproven link)", _E({"echo"}), {"symmetric": True}),
    ("OPPOSE", "REL", "opposes / contradicts", _E({"conflict"}), {"symmetric": True}),
    ("PRECEDE", "REL", "precedes in time", _E({"temporal", "change"}), {}),
    ("FUNDS", "REL", "funds / pays", _E({"value"}), {}),
    ("INVENTS", "REL", "inventor of", _E({"animate", "initial"}), {}),
    ("ASSIGNS", "REL", "assigned to", _E({"official", "link"}), {}),
    # MOD — modifiers (bottom band)
    ("OPEN", "MOD", "unresolved (both sides kept)", _E({"negative"}), {"group": "resolution"}),
    ("CLOSED", "MOD", "resolved", _E({"terminal"}), {"group": "resolution"}),
    ("SAMESRC", "MOD", "both sides from one source", _E({"link"}), {}),
    ("PLURAL", "MOD", "more than one", _E({"group"}), {}),
    ("VARIANT", "MOD", "name variants merged (unverified identity)", _E({"echo", "animate"}), {}),
    ("PAST", "MOD", "before", _E({"initial"}), {"group": "tense"}),
    ("LATER", "MOD", "after / downstream", _E({"terminal", "change"}), {"group": "tense"}),
    ("FOREIGN", "MOD", "foreign / other jurisdiction", _E({"spatial", "change"}), {}),
    ("DISPUTED", "MOD", "disputed", _E({"conflict"}), {"group": "dossier"}),
    ("MISINFO", "MOD", "likely misinformation", _E({"conflict", "negative"}), {"group": "dossier"}),
    ("NEW", "MOD", "new (no prior dossier row)", _E({"initial", "temporal"}), {"group": "dossier"}),
    ("BLOCKED", "MOD", "target had blocks", _E({"hidden"}), {}),
    ("Q1", "MOD", "quantity ≤1", _E({"measure"}), {"group": "qty"}),
    ("Q2", "MOD", "quantity 2–4", _E({"measure", "group"}), {"group": "qty"}),
    ("Q3", "MOD", "quantity 5–15", _E({"measure", "value"}), {"group": "qty"}),
    ("Q4", "MOD", "quantity >15", _E({"measure", "value", "group"}), {"group": "qty"}),
]

# AXIOGLYPH-X extension radicals (docs/truth-lens/GLYPHS_PRIVATE.md, SCRIPT_STUDIES.md). Appended AFTER the core
# inventory so every core index / code point / pack byte is unchanged, and tier="ext" keeps them out of the pinned
# public lexicon generator. Each is added because AI-to-AI traffic needs a primitive the core lacks; each names
# the real-script mechanism that inspired it (glyph_private.CULTURE_ANCHORS carries the citations).
EXT_VERSION = "axioglyph-x1"
_EXT_SPECS: list[tuple] = [
    ("AGENT", "ENTITY", "AI agent (in-family or outsider)", _E({"animate", "machine"}), {}),            # PERSON/ENGINE conflated agents
    ("PROMPT", "ENTITY", "instruction text entering an agent", _E({"textual", "change"}), {}),          # injection surface
    ("SCOPE", "ENTITY", "authorized boundary / treaty", _E({"official", "spatial", "terminal"}), {}),   # Dongba Shu–human treaty
    ("INJECT", "PRED", "instruction smuggled inside data", _E({"hidden", "textual"}),
     {"takes": "PROMPT DOC SITE AGENT", "arity": (1, 2)}),
    ("ATTEST", "PRED", "vouched by a keyed attestation (attester → attested)", _E({"official", "link"}),
     {"takes": "AGENT PERSON DOC SCOPE CLAIM PROMPT", "arity": (1, 2), "ordered": True}),
    ("OVERREACH", "PRED", "action beyond its scope (treaty breach)", _E({"conflict", "spatial"}),
     {"takes": "AGENT PERSON ORG PROMPT SCOPE", "arity": (1, 2), "ordered": True}),
    ("CUE", "PRED", "mnemonic cue: keyword that points at a fuller held record", _E({"echo", "hidden"}),  # Dongba keyword narration
     {"takes": "DOC CLAIM PROMPT DATASET ARCHIVE SECTION", "arity": (1, 1)}),
    ("PRIVATE", "MOD", "in-family channel only (priest-gated)", _E({"hidden", "group"}), {"group": "channel"}),
    # Maya-inspired (SCRIPT_STUDIES §F; glyph_sections.py). Added for hierarchical section glyphs + syllabic bridges.
    ("SECTION", "ENTITY", "a block of logoforms (glyph block / section / chapter)", _E({"group", "textual", "measure"}), {}),
    ("CARTOUCHE", "MOD", "cartouche: this glyph stands for a stored block (expand by key)", _E({"official", "hidden"}), {}),
    ("SUBST", "MOD", "substitution form: body written as codebook codes (Maya head-variant idea)", _E({"echo", "change"}), {}),
    ("PHON", "MOD", "phonetic complement: body spelled out in syllables", _E({"echo", "textual"}), {}),
]


def _build_radicals() -> dict[str, Radical]:
    out, ords = {}, {f: 0 for f in FAMILIES}
    for i, (rid, fam, gloss, feats, extra) in enumerate(_RADICAL_SPECS + _EXT_SPECS):
        if rid in out:
            raise ValueError(f"duplicate radical id {rid}")
        ords[fam] += 1
        bad = set(feats) - set(FEATURES)
        if bad:
            raise ValueError(f"{rid}: unknown features {bad}")
        out[rid] = Radical(rid, fam, gloss, feats, ords[fam], i, tuple((extra.get("takes") or "").split()),
                           tuple(extra.get("arity", (0, 0))), bool(extra.get("ordered")), bool(extra.get("symmetric")),
                           extra.get("group", ""), tuple(extra.get("frame", ())), "ext" if i >= len(_RADICAL_SPECS) else "core")
    if len(out) >= 128:
        raise ValueError("radical index must fit 7 bits for the pack codec")
    return out


RADICALS: dict[str, Radical] = _build_radicals()
BY_INDEX: dict[int, Radical] = {r.index: r for r in RADICALS.values()}


def fam(family: str, ext: bool = False) -> list[str]:
    """Radicals of a family. Core only by default (the pinned axioglyph-v1 lexicon); ext=True adds AXIOGLYPH-X."""
    return [r.id for r in RADICALS.values() if r.family == family and (ext or r.tier == "core")]


# ------------------------------------------------------------------ radical feature vectors → strokes
def radical_vector(rid: str) -> np.ndarray:
    """Named feature vector: [family one-hot | semantic features | ordinal bits (4)]."""
    r = RADICALS[rid]
    fam_v = [1.0 if r.family == f else 0.0 for f in FAMILIES]
    feat_v = [1.0 if f in r.features else 0.0 for f in FEATURES]
    ord_v = [float((r.ordinal >> b) & 1) for b in range(4)]
    return np.array(fam_v + feat_v + ord_v)


def vector_to_radical(v: Iterable[float]) -> str:
    """Inverse of radical_vector: the vector identifies exactly one radical."""
    key = tuple(int(round(x)) for x in v)
    for rid in RADICALS:
        if tuple(int(x) for x in radical_vector(rid)) == key:
            return rid
    raise KeyError("no radical has this feature vector")


def strokes_for_vector(v: Iterable[float]) -> list[tuple]:
    """Pure function: feature vector → unit-cell stroke list. This IS the radical's drawing."""
    v = list(v)
    family = FAMILIES[int(np.argmax(v[: len(FAMILIES)]))]
    feats = [f for f, x in zip(FEATURES, v[len(FAMILIES): len(FAMILIES) + len(FEATURES)]) if x >= 0.5]
    ordinal = sum(int(round(x)) << b for b, x in enumerate(v[len(FAMILIES) + len(FEATURES):]))
    dashed = "negative" in feats
    out = [(*s, "spine", dashed) for s in SPINES[family]]
    for f in feats:
        out += [(*s, f, dashed) for s in FEATURE_STROKES[f]]
    out += [(*SERIFS[b], "serif", False) for b in range(4) if (ordinal >> b) & 1]
    return out


def radical_strokes(rid: str) -> list[tuple]:
    return strokes_for_vector(radical_vector(rid))


def stroke_signature(rid: str) -> str:
    r = RADICALS[rid]
    if r.family == "STATE":
        return "frame:" + json.dumps(r.frame)
    return json.dumps(radical_strokes(rid))


# ------------------------------------------------------------------ logoforms + compounds (the grammar)
@dataclass(frozen=True)
class Logo:
    heads: tuple = ()
    args: tuple = ()          # radical ids (ENTITY) or nested Glyphs
    mods: tuple = ()
    frame: Optional[str] = None


@dataclass(frozen=True)
class Compound:
    rel: str
    left: "Glyph"
    right: "Glyph"
    frame: Optional[str] = None


Glyph = Union[Logo, Compound]
MAX_DEPTH = 4


class GlyphError(ValueError):
    pass


def _gkey(g) -> str:
    return g if isinstance(g, str) else serialize(g)


def canonical(g: Glyph) -> Glyph:
    """Canonical form: primary head first then the rest sorted; mods sorted; args sorted unless the
    primary head is ordered; symmetric relations put the lexically smaller side left."""
    if isinstance(g, Compound):
        l, r = canonical(g.left), canonical(g.right)
        if RADICALS[g.rel].symmetric and serialize(r) < serialize(l):
            l, r = r, l
        return Compound(g.rel, l, r, g.frame)
    heads = tuple(g.heads[:1]) + tuple(sorted(g.heads[1:]))
    args = tuple(a if isinstance(a, str) else canonical(a) for a in g.args)
    if not (heads and RADICALS[heads[0]].ordered):
        args = tuple(sorted(args, key=lambda a: (0 if isinstance(a, str) else 1, _gkey(a))))
    return Logo(heads, args, tuple(sorted(set(g.mods))), g.frame)


def validate(g: Glyph, depth: int = 0) -> Glyph:
    """Type-check against the grammar. Returns the canonical glyph or raises GlyphError."""
    if depth > MAX_DEPTH:
        raise GlyphError(f"nesting deeper than {MAX_DEPTH}")
    if g.frame is not None and (g.frame not in RADICALS or RADICALS[g.frame].family != "STATE"):
        raise GlyphError(f"frame {g.frame!r} is not an evidence STATE radical")
    if isinstance(g, Compound):
        if g.rel not in RADICALS or RADICALS[g.rel].family != "REL":
            raise GlyphError(f"compound relation {g.rel!r} is not a REL radical")
        validate(g.left, depth + 1)
        validate(g.right, depth + 1)
        return canonical(g)
    if not g.heads and not g.args:
        raise GlyphError("a logoform needs a head or an argument")
    for h in g.heads:
        if h not in RADICALS or RADICALS[h].family != "PRED":
            raise GlyphError(f"head {h!r} is not a PRED radical")
    if len(set(g.heads)) != len(g.heads):
        raise GlyphError("repeated head")
    for m in g.mods:
        if m not in RADICALS or RADICALS[m].family != "MOD":
            raise GlyphError(f"modifier {m!r} is not a MOD radical")
    groups = [RADICALS[m].group for m in g.mods if RADICALS[m].group]
    if len(groups) != len(set(groups)):
        raise GlyphError(f"exclusive modifiers combined: {sorted(g.mods)}")
    ents = []
    for a in g.args:
        if isinstance(a, str):
            if a not in RADICALS or RADICALS[a].family != "ENTITY":
                raise GlyphError(f"argument {a!r} is not an ENTITY radical")
            ents.append(a)
        else:
            validate(a, depth + 1)
    if g.heads:
        h = RADICALS[g.heads[0]]
        lo, hi = h.arity
        n = len(g.args)
        if not lo <= n <= hi:
            raise GlyphError(f"{h.id} takes {lo}–{hi} arguments, got {n}")
        for e in ents:
            if e not in h.takes:
                raise GlyphError(f"{h.id} does not take {e} (takes {' '.join(h.takes)})")
    return canonical(g)


def serialize(g: Glyph) -> str:
    """Canonical text spelling.  glyph ::= STATE? ( '[' heads ('/' args)? ('^' mods)? ']' | '(' glyph '~' REL '~' glyph ')' )"""
    f = g.frame or ""
    if isinstance(g, Compound):
        return f"{f}({serialize(g.left)}~{g.rel}~{serialize(g.right)})"
    s = "+".join(g.heads)
    if g.args:
        s += "/" + "+".join(_gkey(a) for a in g.args)
    if g.mods:
        s += "^" + ",".join(g.mods)
    return f"{f}[{s}]"


_TOK = re.compile(r"\s*([A-Z][A-Z0-9_]*|[\[\]()/^+,~])")


def parse(text: str) -> Glyph:
    toks = _TOK.findall(text)
    if "".join(toks) != re.sub(r"\s+", "", text):
        raise GlyphError(f"bad characters in {text!r}")
    pos = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else None

    def take(expect=None):
        t = peek()
        if t is None or (expect and t != expect):
            raise GlyphError(f"expected {expect or 'token'} at {pos[0]} in {text!r}, got {t!r}")
        pos[0] += 1
        return t

    def glyph():
        frame = None
        if peek() not in ("[", "("):
            frame = take()
        if peek() == "(":
            take("(")
            left = glyph()
            take("~")
            rel = take()
            take("~")
            right = glyph()
            take(")")
            return Compound(rel, left, right, frame)
        take("[")
        heads, args, mods = [], [], []
        while peek() not in ("/", "^", "]"):
            heads.append(take())
            if peek() == "+":
                take("+")
        if peek() == "/":
            take("/")
            while True:
                args.append(glyph() if peek() in ("[", "(") or (peek() and pos[0] + 1 < len(toks) and toks[pos[0] + 1] in ("[", "(")) else take())
                if peek() == "+":
                    take("+")
                    continue
                break
        if peek() == "^":
            take("^")
            while True:
                mods.append(take())
                if peek() == ",":
                    take(",")
                    continue
                break
        take("]")
        return Logo(tuple(heads), tuple(args), tuple(mods), frame)

    g = glyph()
    if pos[0] != len(toks):
        raise GlyphError(f"trailing tokens in {text!r}")
    return validate(g)


def L(heads="", args=(), mods="", frame=None) -> Glyph:
    """Builder: L('CONTRA LAPSE EXPIRY', ['PATENT', 'MONEY'], 'OPEN SAMESRC', 'DOCUMENTED')."""
    return validate(Logo(tuple(heads.split()), tuple(args), tuple(mods.split()), frame))


def C(left: Glyph, rel: str, right: Glyph, frame=None) -> Glyph:
    return validate(Compound(rel, left, right, frame))


# ------------------------------------------------------------------ binary pack (speed spelling)
# LOGO     0x80 | hasframe<<4 | nheads(0-7)   [frame] heads… nargs  args…  nmods mods…
# COMPOUND 0xC0 | hasframe<<4                  [frame] rel left right
# a radical is one byte < 0x80; a nested arg is a full glyph (first byte ≥ 0x80).
def pack(g: Glyph) -> bytes:
    out = bytearray()

    def w(x):
        hf = 1 if x.frame else 0
        if isinstance(x, Compound):
            out.append(0xC0 | (hf << 4))
            if hf:
                out.append(RADICALS[x.frame].index)
            out.append(RADICALS[x.rel].index)
            w(x.left)
            w(x.right)
            return
        if len(x.heads) > 7 or len(x.args) > 127 or len(x.mods) > 127:
            raise GlyphError("too many components to pack")
        out.append(0x80 | (hf << 4) | len(x.heads))
        if hf:
            out.append(RADICALS[x.frame].index)
        out.extend(RADICALS[h].index for h in x.heads)
        out.append(len(x.args))
        for a in x.args:
            if isinstance(a, str):
                out.append(RADICALS[a].index)
            else:
                w(a)
        out.append(len(x.mods))
        out.extend(RADICALS[m].index for m in x.mods)

    w(canonical(g))
    return bytes(out)


def unpack(b: bytes) -> Glyph:
    pos = [0]

    def rd():
        v = b[pos[0]]
        pos[0] += 1
        return v

    def r():
        op = rd()
        frame = BY_INDEX[rd()].id if op & 0x10 else None
        if op & 0xC0 == 0xC0:
            rel = BY_INDEX[rd()].id
            left = r()
            right = r()
            return Compound(rel, left, right, frame)
        heads = tuple(BY_INDEX[rd()].id for _ in range(op & 0x07))
        args = []
        for _ in range(rd()):
            if b[pos[0]] >= 0x80:
                args.append(r())
            else:
                args.append(BY_INDEX[rd()].id)
        mods = tuple(BY_INDEX[rd()].id for _ in range(rd()))
        return Logo(heads, tuple(args), mods, frame)

    g = r()
    if pos[0] != len(b):
        raise GlyphError("trailing bytes")
    return validate(g)


# ------------------------------------------------------------------ IDS spelling (Unicode structure operators)
IDS_LR, IDS_TB, IDS_ENC, IDS_LMR = "\u2FF0", "\u2FF1", "\u2FF4", "\u2FF2"


def ids(g: Glyph) -> str:
    """Ideographic Description Sequence: ⿴ frame encloses, ⿰ head|args, ⿱ core over mods, ⿲ compound L|rel|R.
    Radicals are private-use code points (U+E000+index). Binary IDS operators nest left-to-right for >2 parts."""
    def ch(rid):
        return chr(RADICALS[rid].codepoint)

    def seq(op, parts):
        if len(parts) == 1:
            return parts[0]
        return op + parts[0] + seq(op, parts[1:])

    def core(x):
        if isinstance(x, Compound):
            s = IDS_LMR + core_f(x.left) + ch(x.rel) + core_f(x.right)
        else:
            hs = seq(IDS_TB, [ch(h) for h in x.heads]) if x.heads else ""
            as_ = seq(IDS_TB, [ch(a) if isinstance(a, str) else core_f(a) for a in x.args]) if x.args else ""
            s = IDS_LR + hs + as_ if hs and as_ else (hs or as_)
            if x.mods:
                s = IDS_TB + s + seq(IDS_LR, [ch(m) for m in x.mods])
        return s

    def core_f(x):
        return IDS_ENC + ch(x.frame) + core(x) if x.frame else core(x)

    return core_f(canonical(g))


# ------------------------------------------------------------------ gloss
def gloss(g: Glyph) -> str:
    g = canonical(g)
    pre = f"{RADICALS[g.frame].id.lower()}: " if g.frame else ""
    if isinstance(g, Compound):
        return f"{pre}⟨{gloss(g.left)}⟩ —{RADICALS[g.rel].gloss}— ⟨{gloss(g.right)}⟩"
    hs = " + ".join(RADICALS[h].gloss.split(" (")[0] for h in g.heads)
    as_ = ", ".join(RADICALS[a].gloss.split(" (")[0] if isinstance(a, str) else f"⟨{gloss(a)}⟩" for a in g.args)
    ms = "; ".join(RADICALS[m].gloss.split(" (")[0] for m in g.mods)
    s = f"{hs} of {as_}" if hs and as_ else (hs or as_)
    return pre + s + (f" [{ms}]" if ms else "")


# ------------------------------------------------------------------ rendering (ops → SVG and PNG from one list)
FAMILY_COLOR = {"ENTITY": "#9fc6ff", "PRED": "#e4c98a", "REL": "#c7a6ff", "MOD": "#8fe3b0"}
FRAME_COLOR = {True: "#e8ecf2", False: "#f0a060"}  # evidential / interpretive
_EVIDENTIAL = {"OBSERVED", "DOCUMENTED", "SOURCE_BACKED", "IMPLEMENTED", "TESTED", "DEPLOYED", "DISPROVEN"}


def _xf(box, x, y):
    bx, by, bw, bh = box
    return bx + x * bw, by + y * bh


def _radical_ops(rid: str, box, width: float) -> list[tuple]:
    r = RADICALS[rid]
    color = FAMILY_COLOR[r.family]
    pad = 0.1
    box = _square(box)                       # components keep their proportions (no squashing)
    bx, by, bw, bh = box
    width = min(width, 0.055 * bw)
    inner = (bx + pad * bw, by + pad * bh, bw * (1 - 2 * pad), bh * (1 - 2 * pad))
    ops = []
    for s in radical_strokes(rid):
        kind, dashed, sw = s[0], s[-1], width * (0.6 if s[-2] == "serif" else 1.0)
        c = color if s[-2] != "serif" else "#6b768a"
        if kind == "line":
            ops.append(("line", *_xf(inner, s[1], s[2]), *_xf(inner, s[3], s[4]), sw, c, dashed))
        elif kind == "circle":
            cx, cy = _xf(inner, s[1], s[2])
            ops.append(("ellipse", cx, cy, s[3] * inner[2], s[3] * inner[3], sw, c, dashed, False))
        elif kind == "dot":
            cx, cy = _xf(inner, s[1], s[2])
            ops.append(("ellipse", cx, cy, s[3] * inner[2], s[3] * inner[3], sw, c, False, True))
        elif kind == "arc":
            cx, cy = _xf(inner, s[1], s[2])
            ops.append(("arc", cx, cy, s[3] * inner[2], s[3] * inner[3], s[4], s[5], sw, c, dashed))
        elif kind == "poly":
            ops.append(("poly", tuple(_xf(inner, x, y) for x, y in s[1]), sw, c, dashed))
        elif kind == "rect":
            x0, y0 = _xf(inner, s[1], s[2])
            x1, y1 = _xf(inner, s[1] + s[3], s[2] + s[4])
            ops.append(("poly", ((x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)), sw, c, dashed))
        elif kind == "wave":
            x0, y0, x1, _, amp = s[1:6]
            pts = tuple(_xf(inner, x0 + (x1 - x0) * i / 24, y0 + amp * math.sin(2 * math.pi * i / 12)) for i in range(25))
            ops.append(("poly", pts, sw, c, dashed))
    return ops


def _frame_ops(state: str, box, width: float) -> list[tuple]:
    shape, closure, ticks, dashed, slash, dots = RADICALS[state].frame
    c = FRAME_COLOR[state in _EVIDENTIAL]
    bx, by, bw, bh = box
    ops = []
    if shape == "square":
        corners = [(bx, by + bh), (bx, by), (bx + bw, by), (bx + bw, by + bh), (bx, by + bh)]  # left, top, right, bottom
        for i in range(closure):
            ops.append(("line", *corners[i], *corners[i + 1], width, c, dashed))
    else:
        ops.append(("arc", bx + bw / 2, by + bh / 2, bw / 2, bh / 2, 180 - closure / 2 + 90, 180 + closure / 2 + 90, width, c, dashed))
    for t in range(ticks):
        x = bx + bw - (t + 1) * 0.07 * bw
        ops.append(("line", x, by - 0.05 * bh, x, by + 0.04 * bh, width, c, False))
    if slash:
        ops.append(("line", bx + bw, by, bx, by + bh, width, "#ff6b6b", False))
    if dots:
        for (x, y) in ((bx, by), (bx + bw, by), (bx + bw, by + bh), (bx, by + bh)):
            ops.append(("ellipse", x, y, 0.025 * bw, 0.025 * bh, width, c, False, True))
    return ops


def _stack(box, n: int, vertical: bool):
    bx, by, bw, bh = box
    if vertical:
        return [(bx, by + i * bh / n, bw, bh / n) for i in range(n)]
    return [(bx + i * bw / n, by, bw / n, bh) for i in range(n)]


def _square(box):
    bx, by, bw, bh = box
    s = min(bw, bh)
    return (bx + (bw - s) / 2, by + (bh - s) / 2, s, s)


def layout(g: Glyph, box=(0.0, 0.0, 100.0, 100.0)) -> list[tuple]:
    """Glyph → draw ops (absolute coords). Deterministic. Positions are grammatical roles."""
    ops: list[tuple] = []
    width = max(0.6, 0.028 * min(box[2], box[3]))
    if g.frame:
        fb = (box[0] + 0.04 * box[2], box[1] + 0.04 * box[3], 0.92 * box[2], 0.92 * box[3])
        ops += _frame_ops(g.frame, fb, width)
        box = (box[0] + 0.13 * box[2], box[1] + 0.13 * box[3], 0.74 * box[2], 0.74 * box[3])
    bx, by, bw, bh = box
    if isinstance(g, Compound):
        lb, rb = (bx, by + 0.15 * bh, 0.4 * bw, 0.7 * bh), (bx + 0.6 * bw, by + 0.15 * bh, 0.4 * bw, 0.7 * bh)
        ops += layout(g.left, _square(lb))
        ops += _radical_ops(g.rel, (bx + 0.38 * bw, by + 0.32 * bh, 0.24 * bw, 0.36 * bh), width)
        ops += layout(g.right, _square(rb))
        return ops
    core = box
    if g.mods:
        core = (bx, by, bw, 0.8 * bh)
        for m, mb in zip(g.mods, _stack((bx, by + 0.8 * bh, bw, 0.2 * bh), len(g.mods), False)):
            ops += _radical_ops(m, _square(mb), width * 0.7)
    cx, cy, cw, ch = core
    nested = sum(1 for a in g.args if not isinstance(a, str))
    if g.heads and g.args and nested >= 2:   # radical-on-the-left, component grid on the right (like 部首 + phonetic block)
        hb, ab = (cx, cy, 0.26 * cw, ch), (cx + 0.28 * cw, cy, 0.72 * cw, ch)
    elif g.heads and g.args:
        hb, ab = (cx, cy, 0.42 * cw, ch), (cx + 0.44 * cw, cy, 0.56 * cw, ch)
    elif g.heads:
        hb, ab = core, None
    else:
        hb, ab = None, core
    if g.heads:
        for h, b in zip(g.heads, _stack(hb, len(g.heads), True)):
            ops += _radical_ops(h, b, width)
    if g.args and nested >= 2:
        n = len(g.args)
        cols = math.ceil(math.sqrt(n))
        rows = math.ceil(n / cols)
        ax, ay, aw, ah = ab
        cells = [(ax + (i % cols) * aw / cols, ay + (i // cols) * ah / rows, aw / cols, ah / rows) for i in range(n)]
        for a, b in zip(g.args, cells):
            ops += _radical_ops(a, b, width) if isinstance(a, str) else layout(a, _square(b))
    elif g.args:
        vertical = bool(g.heads)
        for a, b in zip(g.args, _stack(ab, len(g.args), vertical)):
            ops += _radical_ops(a, b, width) if isinstance(a, str) else layout(a, _square(b))
    return ops


def _f(x: float) -> str:
    return f"{x:.2f}".rstrip("0").rstrip(".")


def to_svg(g: Glyph, size: int = 128, title: Optional[str] = None, bg: str = "#080a10") -> str:
    parts = []
    for op in layout(g):
        k = op[0]
        if k == "line":
            _, x1, y1, x2, y2, w, c, d = op
            parts.append(f'<line x1="{_f(x1)}" y1="{_f(y1)}" x2="{_f(x2)}" y2="{_f(y2)}" stroke="{c}" stroke-width="{_f(w)}"'
                         f'{" stroke-dasharray=" + chr(34) + _f(w * 2.2) + chr(34) if d else ""}/>')
        elif k == "ellipse":
            _, cx, cy, rx, ry, w, c, d, fill = op
            parts.append(f'<ellipse cx="{_f(cx)}" cy="{_f(cy)}" rx="{_f(rx)}" ry="{_f(ry)}" stroke="{c}" stroke-width="{_f(w)}" '
                         f'fill="{c if fill else "none"}"{" stroke-dasharray=" + chr(34) + _f(w * 2.2) + chr(34) if d else ""}/>')
        elif k == "arc":
            _, cx, cy, rx, ry, a0, a1, w, c, d = op
            p0 = (cx + rx * math.cos(math.radians(a0)), cy + ry * math.sin(math.radians(a0)))
            p1 = (cx + rx * math.cos(math.radians(a1)), cy + ry * math.sin(math.radians(a1)))
            large = 1 if (a1 - a0) % 360 > 180 else 0
            parts.append(f'<path d="M{_f(p0[0])},{_f(p0[1])} A{_f(rx)},{_f(ry)} 0 {large} 1 {_f(p1[0])},{_f(p1[1])}" fill="none" '
                         f'stroke="{c}" stroke-width="{_f(w)}"{" stroke-dasharray=" + chr(34) + _f(w * 2.2) + chr(34) if d else ""}/>')
        elif k == "poly":
            _, pts, w, c, d = op
            parts.append(f'<polyline points="{" ".join(_f(x) + "," + _f(y) for x, y in pts)}" fill="none" stroke="{c}" '
                         f'stroke-width="{_f(w)}" stroke-linejoin="round"{" stroke-dasharray=" + chr(34) + _f(w * 2.2) + chr(34) if d else ""}/>')
    t = html.escape(title if title is not None else serialize(g))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 108" width="{size}" height="{size}" '
            f'stroke-linecap="round"><title>{t}</title><rect x="-4" y="-4" width="108" height="108" fill="{bg}"/>'
            + "".join(parts) + "</svg>")


def _hex(c: str) -> tuple:
    return tuple(int(c[i: i + 2], 16) for i in (1, 3, 5))


def to_png(g: Glyph, path: Path, size: int = 256) -> Path:
    from PIL import Image, ImageDraw
    sc = size / 108.0
    img = Image.new("RGB", (size, size), (8, 10, 16))
    dr = ImageDraw.Draw(img)

    def P(x, y):
        return ((x + 4) * sc, (y + 4) * sc)

    def dline(p0, p1, w, c, dashed):
        if not dashed:
            dr.line([p0, p1], fill=c, width=w)
            return
        L_ = math.dist(p0, p1)
        step = max(3.0, w * 3.0)
        n = max(1, int(L_ / step))
        for i in range(0, n, 2):
            a, b = i / n, min(1.0, (i + 1) / n)
            dr.line([(p0[0] + (p1[0] - p0[0]) * a, p0[1] + (p1[1] - p0[1]) * a),
                     (p0[0] + (p1[0] - p0[0]) * b, p0[1] + (p1[1] - p0[1]) * b)], fill=c, width=w)

    for op in layout(g):
        k = op[0]
        if k == "line":
            _, x1, y1, x2, y2, w, c, d = op
            dline(P(x1, y1), P(x2, y2), max(1, round(w * sc)), _hex(c), d)
        elif k == "ellipse":
            _, cx, cy, rx, ry, w, c, d, fill = op
            (x0, y0), (x1, y1) = P(cx - rx, cy - ry), P(cx + rx, cy + ry)
            dr.ellipse([x0, y0, x1, y1], outline=_hex(c), fill=_hex(c) if fill else None, width=max(1, round(w * sc)))
        elif k == "arc":
            _, cx, cy, rx, ry, a0, a1, w, c, d = op
            pts = [P(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / 48)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / 48)))
                   for i in range(49)]
            for i in range(48):
                if not d or i % 2 == 0:
                    dr.line([pts[i], pts[i + 1]], fill=_hex(c), width=max(1, round(w * sc)))
        elif k == "poly":
            _, pts, w, c, d = op
            pp = [P(x, y) for x, y in pts]
            for a, b in zip(pp, pp[1:]):
                dline(a, b, max(1, round(w * sc)), _hex(c), d)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)
    return path


# ------------------------------------------------------------------ tones (sonification metaphor)
_PENTA = (0, 2, 4, 7, 9)
_OCTAVE = {"STATE": 55.0, "ENTITY": 110.0, "PRED": 220.0, "REL": 330.0, "MOD": 440.0}


def radical_pitch(rid: str) -> float:
    """Family → register, ordinal → pentatonic degree, feature count → octave lift. A label, not physics."""
    r = RADICALS[rid]
    deg = _PENTA[(r.ordinal - 1) % 5] + 12 * ((r.ordinal - 1) // 5 % 2)
    return round(_OCTAVE[r.family] * 2 ** (deg / 12.0), 3)


def chord(g: Glyph) -> list[tuple[str, float, float]]:
    """(radical, Hz, onset s): frame drone, heads arpeggio, args, mods — the glyph's 'sound shape'."""
    out = []

    def walk(x, t0, depth):
        if x.frame:
            out.append((x.frame, radical_pitch(x.frame), t0))
        if isinstance(x, Compound):
            walk(x.left, t0, depth + 1)
            out.append((x.rel, radical_pitch(x.rel), t0 + 0.3))
            walk(x.right, t0 + 0.45, depth + 1)
            return
        t = t0
        for h in x.heads:
            out.append((h, radical_pitch(h), t))
            t += 0.08
        for a in x.args:
            if isinstance(a, str):
                out.append((a, radical_pitch(a), t))
                t += 0.06
            else:
                walk(a, t, depth + 1)
                t += 0.12
        for m in x.mods:
            out.append((m, radical_pitch(m), t + 0.05))

    walk(canonical(g), 0.0, 0)
    return out


def render_wav(g: Glyph, path: Path, seconds: float = 1.4, rate: int = 22050) -> Path:
    n = int(rate * seconds)
    t = np.arange(n) / rate
    sig = np.zeros(n)
    for rid, hz, onset in chord(g):
        s = int(onset * rate)
        if s >= n:
            continue
        env = np.zeros(n)
        env[s:] = np.exp(-(t[s:] - onset) * (1.2 if RADICALS[rid].family == "STATE" else 3.0))
        sig += (0.6 if RADICALS[rid].family == "STATE" else 1.0) * env * np.sin(2 * math.pi * hz * t)
    sig = 0.35 * sig / (np.max(np.abs(sig)) or 1.0)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(np.int16(np.clip(sig, -1, 1) * 32767).tobytes())
    return path


# ------------------------------------------------------------------ glyph-space: keys, similarity, index
ROLES = ("frame", "head", "arg", "mod", "rel")


@lru_cache(maxsize=65536)
def components(g: Glyph) -> tuple:
    """(role, radical, depth) for every radical occurrence. Cached: glyphs are immutable values."""
    out = []

    def walk(x, d):
        if x.frame:
            out.append(("frame", x.frame, d))
        if isinstance(x, Compound):
            out.append(("rel", x.rel, d))
            walk(x.left, d + 1)
            walk(x.right, d + 1)
            return
        out.extend(("head", h, d) for h in x.heads)
        out.extend(("mod", m, d) for m in x.mods)
        for a in x.args:
            if isinstance(a, str):
                out.append(("arg", a, d))
            else:
                walk(a, d + 1)

    walk(canonical(g), 0)
    return tuple(out)


@lru_cache(maxsize=65536)
def radical_set(g: Glyph) -> frozenset:
    return frozenset(r for _, r, _ in components(g))


@lru_cache(maxsize=65536)
def _role_keys(g: Glyph) -> tuple:
    out: dict[str, float] = {}
    for role, r, d in components(g):
        k = f"{role}:{r}"
        out[k] = max(out.get(k, 0.0), 1.0 / (1 + d))
    return tuple(sorted(out.items()))


def role_keys(g: Glyph) -> dict[str, float]:
    """role:radical → weight (max over depths, 1/(1+depth))."""
    return dict(_role_keys(g))


@lru_cache(maxsize=65536)
def stroke_keys(g: Glyph) -> frozenset:
    """Semantic strokes present anywhere in the glyph (what it LOOKS like)."""
    return frozenset(f for _, r, _ in components(g) for f in RADICALS[r].features)


@lru_cache(maxsize=65536)
def bits(g: Glyph) -> int:
    """128-bit radical bag as a Python int: the fast path (AND + popcount)."""
    v = 0
    for r in radical_set(g):
        v |= 1 << RADICALS[r].index
    return v


def fast_sim(a: int, b: int) -> float:
    u = (a | b).bit_count()
    return (a & b).bit_count() / u if u else 0.0


def idf(glyphs: list[Glyph]) -> dict[str, float]:
    df: dict[str, int] = {}
    for g in glyphs:
        for k in role_keys(g):
            df[k] = df.get(k, 0) + 1
    n = len(glyphs)
    return {k: math.log((n + 1) / (v + 1)) + 1.0 for k, v in df.items()}


def similarity(a: Glyph, b: Glyph, weights: Optional[dict] = None) -> dict:
    """0.75 × IDF-weighted Jaccard over role-tagged radicals + 0.25 × Jaccard over semantic strokes."""
    ka, kb = role_keys(a), role_keys(b)
    w = weights or {}
    keys = set(ka) | set(kb)
    num = sum(min(ka.get(k, 0), kb.get(k, 0)) * w.get(k, 1.0) for k in keys)
    den = sum(max(ka.get(k, 0), kb.get(k, 0)) * w.get(k, 1.0) for k in keys)
    jr = num / den if den else 0.0
    sa, sb = stroke_keys(a), stroke_keys(b)
    js = len(sa & sb) / len(sa | sb) if sa | sb else 0.0
    shared = sorted(radical_set(a) & radical_set(b))
    return {"glyph": round(0.75 * jr + 0.25 * js, 4), "radical_jaccard": round(jr, 4), "stroke_jaccard": round(js, 4),
            "shared_radicals": shared, "shared_strokes": sorted(sa & sb)}


def glyph_noise_floor(glyphs: list[Glyph], trials: int = 1000, q: float = 0.99, seed: int = 11) -> dict:
    """Shuffled baseline: rebuild each glyph's role keys from radicals drawn at random (same role, same
    count, field frequencies). Keeps the radical distribution, destroys which radicals go together."""
    if len(glyphs) < 2:
        return {"floor": 1.0, "method": "insufficient glyphs", "n": 0}
    rng = np.random.default_rng(seed)
    w = idf(glyphs)
    pools: dict[str, list[str]] = {r: [] for r in ROLES}
    comps = [components(g) for g in glyphs]
    for cs in comps:
        for role, r, _ in cs:
            pools[role].append(r)

    def fake(cs):
        keys, strokes = {}, set()
        for role, _, d in cs:
            r = pools[role][int(rng.integers(len(pools[role])))]
            k = f"{role}:{r}"
            keys[k] = max(keys.get(k, 0.0), 1.0 / (1 + d))
            strokes |= RADICALS[r].features
        return keys, strokes

    sims = []
    for _ in range(trials):
        i, j = rng.choice(len(glyphs), size=2, replace=False)
        (ka, sa), (kb, sb) = fake(comps[i]), fake(comps[j])
        keys = set(ka) | set(kb)
        num = sum(min(ka.get(k, 0), kb.get(k, 0)) * w.get(k, 1.0) for k in keys)
        den = sum(max(ka.get(k, 0), kb.get(k, 0)) * w.get(k, 1.0) for k in keys)
        js = len(sa & sb) / len(sa | sb) if sa | sb else 0.0
        sims.append(0.75 * (num / den if den else 0) + 0.25 * js)
    s = np.array(sims)
    return {"floor": round(float(np.quantile(s, q)), 4), "quantile": q, "trials": trials, "seed": seed,
            "mean": round(float(s.mean()), 4), "method": "role-preserving radical shuffle (co-occurrence destroyed)"}


class GlyphIndex:
    """Inverted radical index + bitmask prefilter + weighted rerank. Shared radicals = candidate thoughts."""

    def __init__(self) -> None:
        self.items: dict[str, Glyph] = {}
        self.bits: dict[str, int] = {}
        self.post: dict[str, set] = {}

    def add(self, key: str, g: Glyph) -> None:
        g = canonical(g)
        self.items[key] = g
        self.bits[key] = bits(g)
        for r in radical_set(g):
            self.post.setdefault(r, set()).add(key)

    def candidates(self, g: Glyph, min_shared: int = 1) -> dict[str, int]:
        c: dict[str, int] = {}
        for r in radical_set(g):
            for k in self.post.get(r, ()):
                c[k] = c.get(k, 0) + 1
        return {k: v for k, v in c.items() if v >= min_shared}

    def query(self, g: Glyph, k: int = 8, exclude: Optional[str] = None, weights: Optional[dict] = None, prefilter: float = 0.0) -> list[dict]:
        gb = bits(g)
        rows = []
        for key in self.candidates(g):
            if key == exclude:
                continue
            if prefilter and fast_sim(gb, self.bits[key]) < prefilter:
                continue
            s = similarity(g, self.items[key], weights)
            rows.append({"key": key, "glyph_text": serialize(self.items[key]), **s})
        rows.sort(key=lambda r: (-r["glyph"], r["key"]))
        return rows[:k]


# ------------------------------------------------------------------ resonance patterns → glyphs
_PATENT_RX = re.compile(r"^(?:US|EP|WO|CN|DE|JP|KR|GB|FR|CA|AU)\s?\d{4,}[A-Z]?\d?$", re.I)
_FRAMES = set(fam("STATE"))


def qty(n) -> Optional[str]:
    if not isinstance(n, (int, float)) or isinstance(n, bool):
        return None
    return "Q1" if n <= 1 else "Q2" if n <= 4 else "Q3" if n <= 15 else "Q4"


def _frame_of(state: str) -> Optional[str]:
    s = (state or "").upper().replace("-", "_").replace(" ", "_")
    return s if s in _FRAMES else None


def _expected_glyph(expected: str, subject: str, status: str = "") -> Glyph:
    e = (expected or "").casefold()
    args, heads, mods = [], ["ABSENCE"], []
    if "foreign" in e:
        args, mods = ["FILING", "PLACE"], ["FOREIGN"]
    elif "later patents should cite" in e or "cited-by" in e:
        heads, args, mods = ["ABSENCE", "CITE"], ["PATENT"], ["LATER"]
    elif "cite earlier" in e or "prior art" in e:
        heads, args, mods = ["ABSENCE", "CITE"], ["PATENT"], ["PAST"]
    elif "archiv" in e:
        args = ["ARCHIVE", "SITE"]
    elif "fund" in e or "grant" in e or "contract" in e or "award" in e:
        heads, args = ["ABSENCE", "FUND"], ["MONEY", "AGENCY"]
    elif "continuous dated activity" in e or "dated" in e:
        heads, args = ["GAP"], ["EVENT"]
    else:
        args = ["DOC"]
    if _PATENT_RX.match(subject or "") and "PATENT" not in args and heads[0] != "GAP":
        args = args + ["PATENT"] if len(args) < 3 else args
    if heads[0] == "GAP":
        args = ["PATENT", "EVENT"] if _PATENT_RX.match(subject or "") else ["EVENT"]
    if "OPEN" in (status or "").upper():
        mods.append("OPEN")
    return validate(Logo(tuple(heads), tuple(args), tuple(mods)))


def _contradiction_glyph(sh: dict, subject: str, frame: Optional[str]) -> Glyph:
    text = " ".join(str(sh.get(k, "")) for k in ("topic", "a_evidence", "b_evidence")).casefold()
    heads = ["CONTRA"] + (["LAPSE"] if ("laps" in text or "failure to pay" in text) else []) + \
            (["EXPIRY"] if ("expir" in text or "end-of-term" in text) else []) + (["ORIGIN"] if "filed" in text or "priority" in text else [])
    args = ["PATENT"] if _PATENT_RX.match(subject or "") else ["CLAIM"]
    if "fee" in text:
        args.append("MONEY")
    mods = (["OPEN"] if "OPEN" in str(sh.get("status", "")).upper() else []) + (["SAMESRC"] if sh.get("same_source") is True else [])
    q = qty(sh.get("span_years"))
    mods += [q] if q else []
    return validate(Logo(tuple(heads), tuple(args), tuple(mods), frame))


def glyph_for_pattern(p: dict) -> Glyph:
    """Map a resonance pattern record to its logoform. Structure only: subjects/IDs are not in the glyph."""
    sh, kind, subj = p.get("shape") or {}, p.get("kind"), p.get("subject") or ""
    frame = _frame_of(p.get("evidence_class", ""))
    if kind == "CONTRADICTION_SHAPE":
        return _contradiction_glyph(sh, subj, frame)
    if kind == "NEGATIVE_SPACE_SIGNATURE":
        g = _expected_glyph(sh.get("expected", ""), subj, sh.get("status", ""))
        return validate(Logo(g.heads, g.args, g.mods, frame))
    if kind == "TIMELINE_GAP":
        q = qty(sh.get("gap_years"))
        return L("GAP", ["PATENT", "EVENT"] if _PATENT_RX.match(subj) else ["EVENT"], q or "", frame)
    if kind == "TERMINOLOGY_DRIFT":
        return L("DRIFT", ["TERM", "TERM"], "", frame)
    if kind == "CLAIM_GRADE":
        tag = str(sh.get("dossier_tag", "")).upper()
        mods = ["DISPUTED"] if "DISPUTED" in tag and "DOCUMENTED" not in tag else ["MISINFO"] if "MISINFO" in tag else ["NEW"] if tag == "NEW" else []
        if sh.get("target_blocks"):
            mods.append("BLOCKED")
        q = qty(sh.get("support_chains"))
        mods += [q] if q else []
        heads = "GRADE"
        inner = L(heads, ["CLAIM"], " ".join(mods))
        if sh.get("contra_chains"):
            return validate(Compound("OPPOSE", inner, L("CONTRA", ["CLAIM"]), _frame_of(sh.get("grade", "")) or frame))
        return validate(Logo(inner.heads, inner.args, inner.mods, _frame_of(sh.get("grade", "")) or frame))
    if kind == "COOCCURRENCE_MOTIF":
        if sh.get("members"):  # case signature: the member shapes are nested components (Chinese-style composition)
            members = []
            for key in str(sh["members"]).split(";"):
                k, _, rest = key.partition("|")
                if k == "CONTRADICTION_SHAPE":
                    members.append(_contradiction_glyph({"topic": rest, "a_evidence": rest, "b_evidence": rest}, subj, None))
                elif k == "NEGATIVE_SPACE_SIGNATURE":
                    members.append(_expected_glyph(rest, subj))
                elif k == "TIMELINE_GAP":
                    members.append(L("GAP", ["PATENT", "EVENT"] if _PATENT_RX.match(subj) else ["EVENT"]))
            uniq = sorted({serialize(m): m for m in members}.items())
            args = tuple(m for _, m in uniq)[:6]
            if len(args) < 2:
                args = args + ("PATENT",)
            return validate(Logo(("COOCCUR",), args, ("OPEN",) if sh.get("status") == "OPEN" else (), frame))
        args = ["PERSON", "AGENCY" if sh.get("assignee_type") == "AGENCY" else "ORG"]
        mods = ["PLURAL"] if (sh.get("member_count") or 0) > 1 else []
        mods += ["VARIANT"] if sh.get("variant_merge") else []
        q = qty(sh.get("member_count"))
        mods += [q] if q else []
        return L("COOCCUR", args, " ".join(mods), frame)
    return L("", ["DOC"], "", frame)


def relation_for(pa: dict, pb: dict, field_patterns: list[dict]) -> str:
    """KIN when a co-occurrence motif (same inventor + same assignee) in the field names both subjects; else ECHO."""
    sa, sb = pa.get("subject") or "", pb.get("subject") or ""
    if _PATENT_RX.match(sa) and _PATENT_RX.match(sb):
        for q in field_patterns:
            if q.get("kind") == "COOCCURRENCE_MOTIF" and "inventor" in str((q.get("shape") or {}).get("motif", "")) \
                    and sa in q.get("summary", "") and sb in q.get("summary", ""):
                return "KIN"
    return "ECHO"


def compound_for_match(pa: dict, pb: dict, field_patterns: list[dict]) -> Glyph:
    """A structural match becomes a compound glyph framed HYPOTHESIS: ⟨A⟩ ~KIN|ECHO~ ⟨B⟩."""
    return C(glyph_for_pattern(pa), relation_for(pa, pb, field_patterns), glyph_for_pattern(pb), "HYPOTHESIS")


# ------------------------------------------------------------------ lexicon (generated from primitives + attested)
def _base_logoforms() -> list[Glyph]:
    out: list[Glyph] = []
    preds = [RADICALS[h] for h in fam("PRED")]
    for e in fam("ENTITY"):                                   # nouns
        out.append(L("", [e]))
    for h in preds:                                           # head × one argument
        if h.arity[0] <= 1:
            out += [L(h.id, [e]) for e in h.takes]
    for h in preds:                                           # head × two arguments
        if h.arity[1] >= 2:
            pairs = [(a, b) for a in h.takes for b in h.takes] if h.ordered else list(combinations(h.takes, 2))
            if h.id == "DRIFT":
                pairs = [("TERM", "TERM")]
            for a, b in pairs:
                if h.ordered or a != b:
                    try:
                        out.append(L(h.id, [a, b]))
                    except GlyphError:
                        pass
    return out


_HEAD_CLUSTERS = [("CONTRA", ("LAPSE",)), ("CONTRA", ("EXPIRY",)), ("CONTRA", ("LAPSE", "EXPIRY")), ("CONTRA", ("ORIGIN",)),
                  ("CONTRA", ("FUND",)), ("ABSENCE", ("CITE",)), ("ABSENCE", ("FUND",)), ("ABSENCE", ("ORIGIN",)),
                  ("GAP", ("LAPSE",)), ("LAPSE", ("EXPIRY",)), ("ORIGIN", ("RENAME",)), ("BLOCK", ("TAMPER",))]


def generate_lexicon(attested: Optional[list[tuple[Glyph, str]]] = None) -> list[dict]:
    """Deterministic starter lexicon. Every entry is a well-typed composition of real primitives.
    Generated entries are UNATTESTED until a pattern uses them; attested entries carry their pattern ids."""
    seen: dict[str, dict] = {}

    def add(g: Glyph, origin: str):
        s = serialize(g)
        if s not in seen:
            seen[s] = {"glyph": g, "origin": origin, "attested_by": []}

    for g in _base_logoforms():
        add(g, "generated:base")
    for primary, extra in _HEAD_CLUSTERS:                    # predicate clusters (several heads on one argument)
        takes = set(RADICALS[primary].takes)
        for x in extra:
            takes &= set(RADICALS[x].takes) | ({"CLAIM"} if x == "FUND" else set())
        for e in sorted(takes):
            try:
                add(L(" ".join((primary,) + extra), [e]), "generated:cluster")
            except GlyphError:
                pass
        if primary == "CONTRA" and "LAPSE" in extra:
            add(L(" ".join((primary,) + extra), ["PATENT", "MONEY"]), "generated:cluster")
    for s in list(seen):                                       # resolution / tense modifiers where they mean something
        g = seen[s]["glyph"]
        if isinstance(g, Logo) and g.heads and g.heads[0] in ("CONTRA",) and (len(g.args) == 1 or len(g.heads) > 1):
            for m in ("OPEN", "CLOSED"):
                add(validate(Logo(g.heads, g.args, (m,))), "generated:mod")
        if isinstance(g, Logo) and g.heads and g.heads[0] == "ABSENCE" and len(g.args) == 1:
            add(validate(Logo(g.heads, g.args, ("OPEN",))), "generated:mod")
    for st in ("DOCUMENTED", "OBSERVED", "INFERRED", "HYPOTHESIS", "DISPROVEN"):   # claim grades under each frame
        add(L("GRADE", ["CLAIM"], "", st), "generated:frame")
    pat_heads = ["LAPSE", "EXPIRY", "GAP", "ABSENCE", "ORIGIN", "CITE"]
    for h in pat_heads:                                        # sister/echo compounds on patents
        g = L(h, ["PATENT"])
        for rel in ("KIN", "ECHO", "PRECEDE"):
            add(C(g, rel, g, "HYPOTHESIS"), "generated:compound")
    for a, b in combinations(pat_heads, 2):
        add(C(L(a, ["PATENT"]), "ECHO", L(b, ["PATENT"]), "HYPOTHESIS"), "generated:compound")
    for rel, a, b in (("FUNDS", L("", ["AGENCY"]), L("", ["PROGRAM"])), ("FUNDS", L("", ["MONEY"]), L("", ["PERSON"])),
                      ("INVENTS", L("", ["PERSON"]), L("", ["PATENT"])), ("ASSIGNS", L("", ["PATENT"]), L("", ["AGENCY"])),
                      ("ASSIGNS", L("", ["PATENT"]), L("", ["ORG"])), ("SAME", L("", ["PERSON"]), L("", ["PERSON"])),
                      ("SAME", L("", ["ORG"]), L("", ["ORG"])), ("WHY", L("CONTRA", ["PATENT"]), L("LAPSE", ["PATENT", "MONEY"])),
                      ("OPPOSE", L("", ["CLAIM"]), L("", ["CLAIM"])), ("PRECEDE", L("ORIGIN", ["FILING"]), L("ORIGIN", ["PATENT"])),
                      ("PRECEDE", L("ORIGIN", ["PATENT"]), L("LAPSE", ["PATENT"])), ("WHY", L("BLOCK", ["ENGINE"]), L("ABSENCE", ["SITE"]))):
        add(C(a, rel, b), "generated:edge")
    for g, pid in attested or []:
        g = canonical(g)
        add(g, "attested")
        seen[serialize(g)]["attested_by"].append(pid)
    # Stable code points: generated entries index plane 15 in sorted order (they only move when the
    # generator itself changes, which the pinned test catches); newly attested shapes get a plane-16 code
    # from their own hash (linear probing), so attesting one never renumbers another.
    out, used = [], set()
    gen = sorted(k for k, e in seen.items() if e["origin"] != "attested")
    new = sorted(k for k, e in seen.items() if e["origin"] == "attested")
    codes = {k: 0xF0000 + i for i, k in enumerate(gen)}
    for k in new:
        cp = 0x100000 + int(hashlib.sha256(k.encode()).hexdigest(), 16) % 0xFFFE
        while cp in used:
            cp = 0x100000 + (cp - 0x100000 + 1) % 0xFFFE
        used.add(cp)
        codes[k] = cp
    for s in gen + new:
        e, i = seen[s], codes[s]
        g = e["glyph"]
        out.append({"code": f"U+{i:05X}", "codepoint": i, "text": s, "ids": ids(g), "pack_hex": pack(g).hex(),
                    "gloss": gloss(g), "radicals": sorted(radical_set(g)), "origin": e["origin"],
                    "attested_by": sorted(set(e["attested_by"])), "attested": bool(e["attested_by"])})
    return out


def capacity(max_mods: int = 2) -> dict:
    """How far the grammar scales (counted, not guessed). Depth-1 = radicals only; depth-2 = one nested logoform as an argument."""
    from math import comb
    frames = len(fam("STATE")) + 1
    mods = fam("MOD")
    groups: dict[str, int] = {}
    free = 0
    for m in mods:
        if RADICALS[m].group:
            groups[RADICALS[m].group] = groups.get(RADICALS[m].group, 0) + 1
        else:
            free += 1
    # number of modifier sets with ≤ max_mods members respecting exclusivity: expand a polynomial
    poly = [1]
    for size in list(groups.values()) + [1] * free:
        new = [0] * (len(poly) + 1)
        for i, c in enumerate(poly):
            new[i] += c
            new[i + 1] += c * size
        poly = new
    mod_sets = sum(poly[: max_mods + 1])
    cores = 0
    for h in fam("PRED"):
        r = RADICALS[h]
        t = len(r.takes)
        for n in range(r.arity[0], min(r.arity[1], 2) + 1):
            cores += (t ** n) if r.ordered else comb(t + n - 1, n)
    d1 = cores * frames * mod_sets
    # depth-2: replace one argument slot with any depth-1 core (unframed, no mods)
    d2 = 0
    for h in fam("PRED"):
        r = RADICALS[h]
        if r.arity[1] >= 2:
            d2 += len(r.takes) * cores
    return {"radicals": len(RADICALS), "by_family": {f: len(fam(f)) for f in FAMILIES}, "predicate_cores": cores,
            "frames_incl_none": frames, "modifier_sets_le_%d" % max_mods: mod_sets, "depth1_well_typed": d1,
            "depth2_one_nested_arg_unframed": d2 * mod_sets, "pua_slots": {"radicals_bmp": 6400, "logoforms_planes_15_16": 131068}}


def lexicon_sha(entries: list[dict]) -> str:
    return hashlib.sha256("\n".join(e["text"] for e in entries).encode()).hexdigest()


# ------------------------------------------------------------------ sheets (deliverables)
def radical_sheet_svg(cols: int = 10) -> str:
    rids = list(RADICALS)
    rows = math.ceil(len(rids) / cols)
    cell = 120
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{cols * cell}" height="{rows * cell}" font-family="monospace">'
             f'<rect width="100%" height="100%" fill="#07090f"/>']
    for i, rid in enumerate(rids):
        x, y = (i % cols) * cell, (i // cols) * cell
        r = RADICALS[rid]
        g = Logo((), (), (), rid) if r.family == "STATE" else None
        inner = to_svg(g if g else _radical_only(rid), size=86, title=rid) if True else ""
        inner = inner.replace("<svg ", f'<svg x="{x + 17}" y="{y + 4}" ', 1)
        parts.append(inner)
        parts.append(f'<text x="{x + cell / 2}" y="{y + 104}" fill="#b4bec8" font-size="10" text-anchor="middle">{rid}</text>'
                     f'<text x="{x + cell / 2}" y="{y + 116}" fill="#5f6a7f" font-size="8" text-anchor="middle">U+{r.codepoint:04X} {r.family}</text>')
    parts.append("</svg>")
    return "".join(parts)


@dataclass(frozen=True)
class _RadicalOnly:
    rid: str
    frame: Optional[str] = None


def _radical_only(rid: str):
    return _RadicalOnly(rid)


_orig_layout = layout


def layout(g, box=(0.0, 0.0, 100.0, 100.0)):  # noqa: F811 — extends layout for sheet cells (single radical / bare frame)
    if isinstance(g, _RadicalOnly):
        return _radical_ops(g.rid, box, max(0.6, 0.028 * min(box[2], box[3])) * 1.3)
    if isinstance(g, Logo) and not g.heads and not g.args and g.frame:
        return _frame_ops(g.frame, (box[0] + 4, box[1] + 4, box[2] - 8, box[3] - 8), 2.6)
    return _orig_layout(g, box)


def lexicon_html(entries: list[dict], svg_dir_rel: str = "lexicon") -> str:
    cards = []
    for e in entries:
        cards.append(f"<div class='c{' a' if e['attested'] else ''}'><img src='{svg_dir_rel}/{e['code'][2:]}.svg' loading='lazy'>"
                     f"<div class='k'>{e['code']}</div><div class='t'>{html.escape(e['text'])}</div>"
                     f"<div class='g'>{html.escape(e['gloss'])}</div></div>")
    n_att = sum(e["attested"] for e in entries)
    return (f"<!doctype html><html><head><meta charset='utf-8'><title>AXIOGLYPH lexicon</title><style>"
            "body{background:#07090f;color:#d6dbe4;font:12px/1.35 ui-monospace,monospace;margin:0;padding:16px}"
            "main{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:8px}"
            ".c{background:#101624;border:1px solid #1f283a;border-radius:5px;padding:6px}.c.a{border-color:#e4c98a}"
            ".c img{width:96px;height:96px;display:block;margin:auto}.k{color:#7d8799;font-size:10px}"
            ".t{color:#9fc6ff;word-break:break-all;font-size:10px}.g{color:#aab3c2;font-size:10px}</style></head><body>"
            f"<h1>AXIOGLYPH lexicon — {len(entries)} logoforms ({n_att} attested by real patterns, gold border)</h1>"
            "<p>Compositions of ~70 radicals under a typed grammar (docs/truth-lens/GLYPHS.md). Generated entries are well-typed "
            "but unattested until a pattern uses them. This shapes representation and retrieval, not consciousness. Credit: "
            f"{html.escape(CREDIT)}</p><main>{''.join(cards)}</main></body></html>")


def write_deliverables(out: Path, attested: Optional[list[tuple[Glyph, str]]] = None, pngs: int = 24) -> dict:
    out = Path(out)
    (out / "lexicon").mkdir(parents=True, exist_ok=True)
    (out / "samples").mkdir(parents=True, exist_ok=True)
    lex = generate_lexicon(attested)
    for e in lex:
        (out / "lexicon" / f"{e['code'][2:]}.svg").write_text(to_svg(parse(e["text"]), title=f"{e['code']} {e['text']}"))
    (out / "lexicon.json").write_text(json.dumps({"version": SCRIPT_VERSION, "credit": CREDIT, "sha256": lexicon_sha(lex),
                                                   "n": len(lex), "entries": lex}, indent=1, ensure_ascii=False))
    (out / "lexicon.html").write_text(lexicon_html(lex))
    (out / "radicals.svg").write_text(radical_sheet_svg())
    rad = [{"id": r.id, "family": r.family, "gloss": r.gloss, "code": f"U+{r.codepoint:04X}", "features": sorted(r.features),
            "ordinal": r.ordinal, "vector": radical_vector(r.id).astype(int).tolist(), "pitch_hz": radical_pitch(r.id),
            **({"takes": list(r.takes), "arity": list(r.arity)} if r.family == "PRED" else {})} for r in RADICALS.values()]
    (out / "radicals.json").write_text(json.dumps(rad, indent=1, ensure_ascii=False))
    picks = [e for e in lex if e["attested"]] + [e for e in lex if not e["attested"] and e["origin"] in ("generated:compound", "generated:cluster")]
    for e in picks[:pngs]:
        g = parse(e["text"])
        to_png(g, out / "samples" / f"{e['code'][2:]}.png")
        (out / "samples" / f"{e['code'][2:]}.svg").write_text(to_svg(g, size=256))
        render_wav(g, out / "samples" / f"{e['code'][2:]}.wav")
    cap = capacity()
    (out / "capacity.json").write_text(json.dumps(cap, indent=1))
    return {"n": len(lex), "attested": sum(e["attested"] for e in lex), "sha256": lexicon_sha(lex), "capacity": cap, "out": str(out)}


if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1 and sys.argv[1] != "--deliver":
        g = parse(sys.argv[1])
        print(json.dumps({"text": serialize(g), "gloss": gloss(g), "ids": ids(g), "pack": pack(g).hex(), "radicals": sorted(radical_set(g))},
                         ensure_ascii=False, indent=1))
    else:
        print(json.dumps(write_deliverables(Path(sys.argv[2] if len(sys.argv) > 2 else "/workspace/deliverables/truth-lens/glyphs")), indent=1))
