#!/usr/bin/env python3
"""AXIOS resonance pattern engine — similarity matching over encoded structural features.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Vision (S3v3n, 2026-11-23): every investigative pattern becomes a "resonance point" — a harmonic
shape (Fourier spiral glyph) and a tone, kept in memory, so new findings can be matched against
the whole field at once.

What this actually is (read docs/truth-lens/RESONANCE.md):
  * a pattern = a typed record pulled from hunt/axios output, with provenance back to the
    graph edges / contradiction / negative-space records it came from;
  * a deterministic structural feature vector per pattern;
  * an rFFT of that vector = the "Fourier spiral" coefficients, drawn as a glyph and played as a
    tone (reusing anchors.render_glyph / anchors.render_wav). Frequencies are a REPRESENTATION;
  * "resonance" / "pull" = a measured cosine similarity on the wrap-safe spectral vector,
    compared with a noise floor from shuffled baselines. It is not intuition and not physics.
  * Matches above the floor PROPOSE pivots/hypotheses, labelled HYPOTHESIS, never promoted.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from pathlib import Path
from typing import Iterable, Optional

import numpy as np

import anchors
import evidence as ev
import glyphs as GL
from evidence import now_iso
from memory import MemoryStore

CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
PATTERN_KINDS = ("CONTRADICTION_SHAPE", "NEGATIVE_SPACE_SIGNATURE", "TIMELINE_GAP", "TERMINOLOGY_DRIFT",
                 "COOCCURRENCE_MOTIF", "CLAIM_GRADE")
COLUMNS = ("SIGNAL", "PATTERN", "RESONANT MATCH", "TESTING", "CONFIRMED", "KILLED")
TOKEN_BINS = 48
SERIES_LEN = 64  # fixed so every pattern has the same spectrum geometry
ENCODING_VERSION = "resonance-v1"
HEAD_WEIGHT = 0.5  # structural head vs unit-norm token histogram (measured: 1.5 made every case signature ≈0.96 alike)
_ID_RX = re.compile(r"\b(?:US|EP|WO|CN|DE|JP|KR|GB|FR|CA|AU)\s?\d{4,}[A-Z]?\d?\b", re.I)
_YEAR_RX = re.compile(r"\b(1[89]\d\d|20\d\d)-\d\d-\d\d\b")
_STOP = set("the a an of and or to in on for by is are was be as at with from that this its it via no not only"
            " should page patent patents earlier later".split())


# ------------------------------------------------------------------ helpers
def _fnv(s: str) -> int:
    h = 2166136261
    for b in s.encode("utf-8"):
        h ^= b
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def _sha(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def strip_ids(text: str) -> str:
    """Remove publication numbers and ISO dates so the SHAPE, not the subject, is encoded."""
    t = _ID_RX.sub(" <ID> ", text or "")
    t = _YEAR_RX.sub(" <DATE> ", t)
    return " ".join(t.split())


def shape_tokens(text: str) -> list[str]:
    words = re.findall(r"[a-z][a-z0-9_]+", strip_ids(text).casefold())
    return sorted({w for w in words if w not in _STOP and len(w) > 2})


def _year(d: str) -> Optional[int]:
    m = re.match(r"(\d{4})", d or "")
    return int(m.group(1)) if m else None


# ------------------------------------------------------------------ pattern records
def make_pattern(kind: str, subject: str, summary: str, shape: dict, provenance: list[dict], evidence_class: str,
                 source_run: str, tokens: Optional[list[str]] = None) -> dict:
    if kind not in PATTERN_KINDS:
        raise ValueError(f"pattern kind {kind!r} not in {PATTERN_KINDS}")
    if not provenance:
        raise ValueError("a pattern needs provenance back to evidence (kernel §38: every edge answers WHY)")
    toks = tokens if tokens is not None else shape_tokens(summary + " " + " ".join(f"{k} {v}" for k, v in shape.items() if isinstance(v, str)))
    body = {"kind": kind, "subject": subject, "shape": shape, "tokens": toks, "source_run": source_run}
    return {"id": "pat:" + _sha(body)[:12], **body, "summary": summary, "provenance": provenance,
            "evidence_class": evidence_class, "state": "PATTERN"}


def _src_url(graph: dict, sid: str) -> str:
    for s in graph.get("sources") or []:
        if s.get("id") == sid:
            return s.get("url", "")
    return ""


def extract_from_run(run_dir: Path) -> list[dict]:
    """Pull structural patterns from a hunt/OSINT_RECON directory (graph.json + negative_space.json).

    Accepts either the recon dir (…/US10144532B2) or its hunt/ subdir."""
    d = Path(run_dir)
    if not (d / "graph.json").exists() and (d / "hunt" / "graph.json").exists():
        d = d / "hunt"
    g = json.loads((d / "graph.json").read_text())
    neg = json.loads((d / "negative_space.json").read_text()) if (d / "negative_space.json").exists() else {}
    run = str(d)
    pats: list[dict] = []

    # 1. contradiction shapes ------------------------------------------------------------
    for c in g.get("contradictions") or []:
        a, b = c.get("A", {}), c.get("B", {})
        subj = (_ID_RX.search(c.get("topic", "")) or _ID_RX.search(a.get("claim", "")))
        subj = subj.group(0) if subj else c.get("topic", "")
        ya = [int(x) for x in re.findall(r"\b(20\d\d|19\d\d)-\d\d-\d\d", a.get("claim", ""))]
        yb = [int(x) for x in re.findall(r"\b(20\d\d|19\d\d)-\d\d-\d\d", b.get("claim", ""))]
        span = abs(ya[0] - yb[0]) if ya and yb else None
        shape = {"topic": strip_ids(c.get("topic", "")), "a_evidence": strip_ids(a.get("evidence", "")),
                 "b_evidence": strip_ids(b.get("evidence", "")), "same_source": a.get("source") == b.get("source"),
                 "status": c.get("status", ""), "span_years": span, "a_year": ya[0] if ya else None, "b_year": yb[0] if yb else None}
        prov = [{"record": "contradiction", "id": c.get("id"), "source": a.get("source"), "url": _src_url(g, a.get("source")),
                 "quote": a.get("evidence")}, {"record": "contradiction", "id": c.get("id"), "source": b.get("source"),
                 "url": _src_url(g, b.get("source")), "quote": b.get("evidence")}]
        summ = f"{subj}: {a.get('claim')} vs {b.get('claim')} ({c.get('status')})"
        pats.append(make_pattern("CONTRADICTION_SHAPE", subj, summ, shape, prov, "DOCUMENTED", run,
                                 shape_tokens(" ".join([shape["topic"], shape["a_evidence"], shape["b_evidence"], shape["status"]]))))

    # 2. negative-space signatures + 3. timeline gaps ----------------------------------
    for f in neg.get("NEGATIVE_SPACE_FINDINGS") or []:
        ent = f.get("entity", "")
        prov = [{"record": "negative_space", "entity": ent, "expected": f.get("expected"), "observed": f.get("observed"),
                 "searched": f.get("searched"), "status": f.get("status")}]
        m = re.search(r"between (\d{4}-\d\d-\d\d) and (\d{4}-\d\d-\d\d) \((\d+) years?\)", f.get("observed", ""))
        if m:
            shape = {"expected": "continuous dated activity", "gap_years": int(m.group(3)), "from_year": _year(m.group(1)),
                     "to_year": _year(m.group(2)), "status": "/".join(f.get("status") or [])}
            pats.append(make_pattern("TIMELINE_GAP", ent, f"{ent}: no recorded event {m.group(1)} → {m.group(2)} ({m.group(3)} y)",
                                     shape, prov, "OBSERVED", run, shape_tokens("timeline gap no recorded event legal events")))
            continue
        count = re.search(r"\b(\d+)\b", f.get("observed", ""))
        shape = {"expected": strip_ids(f.get("expected", "")), "observed_shape": strip_ids(re.sub(r"\[.*?\]", "[…]", f.get("observed", ""))),
                 "observed_count": int(count.group(1)) if count else 0, "searched": ";".join(f.get("searched") or []),
                 "status": "/".join(f.get("status") or [])}
        pats.append(make_pattern("NEGATIVE_SPACE_SIGNATURE", ent, f"{ent}: EXPECTED {f.get('expected')} | OBSERVED {f.get('observed')}",
                                 shape, prov, "OBSERVED", run, shape_tokens(shape["expected"] + " " + shape["searched"])))

    # 5. co-occurrence motifs: ≥2 patents sharing the same (inventor, assignee) pair -------
    nodes = {n["id"]: n for n in g.get("nodes") or []}
    inv, asg = {}, {}
    for e in g.get("edges") or []:
        if e.get("relation") == "inventor_of":
            inv.setdefault(e["to"], []).append(e)
        elif e.get("relation") == "original_assignee":
            asg.setdefault(e["from"], []).append(e)
    def _pkey(pid: str) -> str:  # first + last name token: "Salvatore Cezar Pais" ~ "Salvatore Pais" (VARIANT, not identity)
        w = re.findall(r"[a-z]+", ((nodes.get(pid) or {}).get("name") or pid).casefold())
        return f"{w[0]} {w[-1]}" if len(w) >= 2 else " ".join(w)
    pairs: dict[tuple, list] = {}
    for pid, ies in inv.items():
        for ie in ies:
            for ae in asg.get(pid, []):
                pairs.setdefault((_pkey(ie["from"]), ae["to"]), []).append((pid, ie, ae))
    for (pk, org), rows in sorted(pairs.items()):
        pids = sorted({r[0] for r in rows})
        if len(pids) < 2:
            continue
        org_type = (nodes.get(org) or {}).get("type", "")
        variants = sorted({(nodes.get(r[1]["from"]) or {}).get("name", r[1]["from"]) for r in rows})
        shape = {"motif": "same inventor + same assignee across patents", "member_count": len(pids), "assignee_type": org_type,
                 "name_variants": ";".join(variants),
                 "variant_merge": "first+last name match only (UNVERIFIED same person)" if len(variants) > 1 else ""}
        prov = [{"record": "edge", "from": ie["from"], "to": ie["to"], "relation": ie["relation"], "why": ie.get("why"),
                 "source": ie.get("source"), "url": _src_url(g, ie.get("source"))} for _, ie, _ in rows] + \
               [{"record": "edge", "from": ae["from"], "to": ae["to"], "relation": ae["relation"], "why": ae.get("why"),
                 "source": ae.get("source"), "url": _src_url(g, ae.get("source"))} for _, _, ae in rows]
        pn = [(nodes.get(p) or {}).get("name", p) for p in pids]
        on = (nodes.get(org) or {}).get("name", org)
        pen = " / ".join(variants)
        pats.append(make_pattern("COOCCURRENCE_MOTIF", f"{pen} × {on}", f"{pen} is inventor and {on} is assignee on {', '.join(pn)}",
                                 shape, prov, "DOCUMENTED" if len(variants) == 1 else "CORRELATED", run,
                                 shape_tokens(f"inventor assignee cooccurrence {org_type.lower()}")))

    # 4. terminology drift: from a SHADOW_DRIFT_TRACE output if one sits beside the run --
    for cand in (d / "shadow_drift_trace.json", d.parent / "shadow_drift_trace.json"):
        if cand.exists():
            dr = json.loads(cand.read_text())
            for s in dr.get("shifts") or dr.get("terminology_shifts") or []:
                if not isinstance(s, dict):
                    continue
                frm, to = s.get("from") or s.get("old") or "", s.get("to") or s.get("new") or ""
                shape = {"from_term": strip_ids(frm), "to_term": strip_ids(to), "state": s.get("state", "")}
                prov = [{"record": "drift", "file": str(cand), **{k: v for k, v in s.items() if isinstance(v, (str, int, float))}}]
                pats.append(make_pattern("TERMINOLOGY_DRIFT", frm or to, f"terminology shift {frm!r} → {to!r}", shape, prov,
                                         "CORRELATED", run, shape_tokens(f"terminology drift {frm} {to}")))
            break
    return pats + subject_signatures(pats, run)


def shape_key(p: dict) -> str:
    """Subject-free identity of a pattern's shape (numbers dropped): what kind of thing happened."""
    sh = p["shape"]
    keep = {"CONTRADICTION_SHAPE": ("topic", "b_evidence"), "NEGATIVE_SPACE_SIGNATURE": ("expected",),
            "TIMELINE_GAP": ("expected",), "TERMINOLOGY_DRIFT": ("from_term", "to_term"), "CLAIM_GRADE": ("grade",),
            "COOCCURRENCE_MOTIF": ("motif",)}.get(p["kind"], ())
    return p["kind"] + "|" + "|".join(str(sh.get(k, "")) for k in keep)


def subject_signatures(pats: list[dict], run: str) -> list[dict]:
    """Case signature per subject: the SET of pattern shapes on one entity (e.g. fee-lapse contradiction +
    US-only family + multi-year event gap). Lets two entities be compared as wholes."""
    by: dict[str, list[dict]] = {}
    for p in pats:
        if p["kind"] in ("CONTRADICTION_SHAPE", "NEGATIVE_SPACE_SIGNATURE", "TIMELINE_GAP") and _ID_RX.fullmatch(p["subject"] or ""):
            by.setdefault(p["subject"], []).append(p)
    out = []
    for subj, members in sorted(by.items()):
        keys = sorted({shape_key(m) for m in members})
        if len(keys) < 2:
            continue
        shape = {"motif": "case signature (pattern shapes co-occurring on one entity)", "member_count": len(keys),
                 "members": ";".join(keys), "status": "OPEN" if any("OPEN" in str(m["shape"].get("status")) for m in members) else ""}
        prov = [{"record": "pattern", "id": m["id"], "kind": m["kind"], "url": next((x.get("url") for x in m["provenance"] if x.get("url")), "")}
                for m in members]
        toks = ["sig_" + format(_fnv(k), "08x") for k in keys]
        out.append(make_pattern("COOCCURRENCE_MOTIF", subj, f"{subj} case signature: " + " + ".join(k.split("|", 1)[1][:60] or k for k in keys),
                                shape, prov, "INFERRED", run, toks))
    return out


def extract_from_journey2(targets_dir: Path) -> list[dict]:
    """CLAIM_GRADE patterns from Journey-2 topic runs: how each claim graded, support/contra chains, blocks."""
    pats = []
    for rj in sorted(Path(targets_dir).glob("*/run.json")):
        r = json.loads(rj.read_text())
        grades = {}
        for st in r.get("stages") or []:
            m = re.match(r"(C\d+) → (\w+) \(support chains (\d+), contra (\d+)\)", st.get("detail", ""))
            if st.get("stage") == "GRADE CLAIM" and m:
                grades[m.group(1)] = (m.group(2), int(m.group(3)), int(m.group(4)))
        blocks = len((r.get("result") or {}).get("blocks") or [])
        for c in r.get("claims") or []:
            if c["id"] not in grades:
                continue
            state, sup, con = grades[c["id"]]
            urls = [x.get("url") for x in c.get("cited") or [] if x.get("status") == "ok"][:6]
            shape = {"grade": state, "support_chains": sup, "contra_chains": con, "dossier_tag": c.get("dossier_tag", ""),
                     "target_blocks": blocks}
            prov = [{"record": "claim_grade", "run": str(rj), "claim": c["id"], "url": u} for u in urls] or \
                   [{"record": "claim_grade", "run": str(rj), "claim": c["id"], "url": ""}]
            pats.append(make_pattern("CLAIM_GRADE", f"{rj.parent.name}:{c['id']}", f"{rj.parent.name} {c['id']} '{c['text'][:90]}' → {state} "
                                     f"(support {sup}, contra {con})", shape, prov, state if state in ("DOCUMENTED", "SOURCE_BACKED") else "UNVERIFIED",
                                     str(rj.parent), shape_tokens(c["text"])))
    return pats


# ------------------------------------------------------------------ encoding
_NUMERIC = ("span_years", "gap_years", "member_count", "observed_count", "support_chains", "contra_chains")


def structural_features(p: dict) -> dict:
    """Named, explainable features. Same keys for every pattern so vectors are comparable."""
    sh = p["shape"]
    f = {f"kind:{k}": 1.0 if p["kind"] == k else 0.0 for k in PATTERN_KINDS}
    for k in _NUMERIC:
        v = sh.get(k)
        f[f"num:{k}"] = math.log1p(float(v)) if isinstance(v, (int, float)) and not isinstance(v, bool) and v is not None else 0.0
    f["flag:open"] = 1.0 if "OPEN" in str(sh.get("status", "")).upper() else 0.0
    f["flag:absence"] = 1.0 if "ABSENCE_OBSERVED" in str(sh.get("status", "")) else 0.0
    f["flag:same_source"] = 1.0 if sh.get("same_source") is True else 0.0
    f["flag:agency"] = 1.0 if sh.get("assignee_type") == "AGENCY" else 0.0
    return f


def feature_series(p: dict) -> np.ndarray:
    """Deterministic fixed-length series: [structural features | hashed shape-token histogram], zero-padded."""
    sf = structural_features(p)
    head = np.array([sf[k] for k in sorted(sf)], dtype=np.float64)
    hist = np.zeros(TOKEN_BINS)
    for t in p["tokens"]:
        hist[_fnv(t) % TOKEN_BINS] += 1.0
    if hist.sum():
        hist /= np.linalg.norm(hist)
    s = np.concatenate([head * HEAD_WEIGHT, hist])
    out = np.zeros(SERIES_LEN)
    out[: min(SERIES_LEN, s.size)] = s[:SERIES_LEN]
    return out


def spiral(series: np.ndarray) -> dict:
    spec = np.fft.rfft(series)
    return {"magnitude": np.abs(spec).tolist(), "phase": np.angle(spec).tolist(), "complex": [[float(c.real), float(c.imag)] for c in spec]}


def wrap_safe(sp: dict) -> np.ndarray:
    """Wrap-safe spectral vector: magnitude-weighted (cos φ, sin φ) for every non-DC bin.

    Same idea as anchors.wrap_safe_unit (phase as cos/sin, so a phase crossing ±π moves the vector
    continuously), but weighted by magnitude instead of concatenating log-magnitudes: measured on the
    US10144532B2 run, log-magnitude spectra of non-negative series all correlate (shuffled mean 0.84),
    which leaves no room between noise and signal. DC is dropped (it only encodes the series mean)."""
    mag = np.array(sp["magnitude"])[1:]
    ph = np.array(sp["phase"])[1:]
    v = np.concatenate([mag * np.cos(ph), mag * np.sin(ph)])
    n = np.linalg.norm(v)
    return v / n if n else v


def decode_series(sp: dict) -> np.ndarray:
    """Round trip: spiral coefficients → the exact feature series (irfft)."""
    c = np.array([complex(a, b) for a, b in sp["complex"]])
    return np.fft.irfft(c, n=SERIES_LEN)


def encode(p: dict, embed: bool = False) -> dict:
    s = feature_series(p)
    sp = spiral(s)
    enc = {"version": ENCODING_VERSION, "series": s.tolist(), "spiral": sp, "unit": wrap_safe(sp).tolist(),
           "features": structural_features(p), "embedding": {"status": "not requested", "basis": "structural only"}}
    if embed:
        e = anchors.try_embedding(p["summary"])
        if e and e.get("status") == "ok":
            enc["embedding"] = {"status": "ok", "model": e["model"], "dim": e["dim"], "unit": e["unit"],
                                "basis": "structural + nomic embedding (cosine averaged 0.7/0.3)"}
        else:
            enc["embedding"] = {"status": (e or {}).get("status", "skipped"), "reason": (e or {}).get("reason", ""),
                                "basis": "structural only (embedding unavailable)"}
    enc["sha256"] = _sha({"series": enc["series"]})
    return enc


def similarity(ea: dict, eb: dict) -> dict:
    a, b = np.array(ea["unit"]), np.array(eb["unit"])
    s = float(np.dot(a, b))
    out = {"structural": round(s, 4), "score": round(s, 4), "basis": "structural"}
    xa, xb = ea.get("embedding") or {}, eb.get("embedding") or {}
    if xa.get("status") == "ok" and xb.get("status") == "ok" and xa.get("model") == xb.get("model"):
        es = float(np.dot(np.array(xa["unit"]), np.array(xb["unit"])))
        out.update(embedding=round(es, 4), score=round(0.7 * s + 0.3 * es, 4), basis="structural+embedding")
    return out


def shared_features(pa: dict, pb: dict, ea: dict, eb: dict) -> list[str]:
    fa, fb = ea["features"], eb["features"]
    out = [k for k in sorted(fa) if fa[k] and fb[k] and (k.startswith(("kind:", "flag:")) or abs(fa[k] - fb[k]) <= 0.35)]
    for k in sorted(set(pa["shape"]) & set(pb["shape"])):
        va, vb = pa["shape"][k], pb["shape"][k]
        if isinstance(va, str) and va and va == vb:
            out.append(f"shape:{k}={va[:60]}")
    tok = sorted(set(pa["tokens"]) & set(pb["tokens"]))
    if tok:
        out.append("tokens:" + ",".join(tok[:12]))
    return out


def why_question(pa: dict, pb: dict, shared: list[str]) -> str:
    sh = "; ".join(s for s in shared if not s.startswith("tokens:"))[:220] or "only vocabulary overlap"
    return (f"WHY ARE THESE CONNECTED? {pa['subject']} and {pb['subject']} share [{sh}]. "
            f"Is that one cause (same office, same policy, same decision) or two independent events that look alike? "
            f"What record would show they are NOT connected?")


# ------------------------------------------------------------------ noise floor
def noise_floor(encs: list[dict], patterns: list[dict], trials: int = 1000, q: float = 0.99, seed: int = 7) -> dict:
    """Shuffled-baseline floor: permute each pattern's feature series independently (destroys structure,
    keeps the value distribution), re-encode, take the q-quantile of the pairwise similarities. Deterministic (seeded)."""
    rng = np.random.default_rng(seed)
    series = [np.array(e["series"]) for e in encs]
    sims = []
    if len(series) < 2:
        return {"floor": 1.0, "method": "insufficient patterns", "n": 0}
    for _ in range(trials):
        i, j = rng.choice(len(series), size=2, replace=False)
        a = wrap_safe(spiral(rng.permutation(series[i])))
        b = wrap_safe(spiral(rng.permutation(series[j])))
        sims.append(float(np.dot(a, b)))
    sims = np.array(sims)
    return {"floor": round(float(np.quantile(sims, q)), 4), "quantile": q, "trials": trials, "seed": seed,
            "mean": round(float(sims.mean()), 4), "std": round(float(sims.std()), 4), "max": round(float(sims.max()), 4),
            "method": "pairwise similarity of independently permuted feature series (structure destroyed)"}


def perturbation_floor(encs: list[dict], patterns: list[dict]) -> dict:
    """Second baseline: real pairs of DIFFERENT kinds. A same-kind match should beat cross-kind similarity."""
    sims = []
    for i in range(len(encs)):
        for j in range(i + 1, len(encs)):
            if patterns[i]["kind"] != patterns[j]["kind"]:
                sims.append(similarity(encs[i], encs[j])["structural"])
    if not sims:
        return {"cross_kind_q95": None, "n": 0}
    return {"cross_kind_q95": round(float(np.quantile(sims, 0.95)), 4), "cross_kind_max": round(max(sims), 4), "n": len(sims)}


# ------------------------------------------------------------------ resonance memory (append-only, memory.py)
class ResonanceMemory:
    def __init__(self, path: Path) -> None:
        self.store = MemoryStore(path)

    def patterns(self) -> list[dict]:
        out = []
        for it in self.store._items().values():
            if it["type"] == "PATTERN" and it.get("payload"):
                out.append(it["payload"])
        # latest board-state events override the column (append-only status log)
        return out

    def ids(self) -> set:
        return {p["pattern"]["id"] for p in self.patterns()}

    def remember(self, p: dict, enc: dict) -> dict:
        if p["id"] in self.ids():
            return next(x for x in self.patterns() if x["pattern"]["id"] == p["id"])
        url = next((x.get("url") for x in p["provenance"] if x.get("url")), "")
        src = {"kind": "truth-lens-run", "ref": p["source_run"], "url": url}
        # A pattern is our reading of the evidence: stored INFERRED, never as a fact.
        self.store.upload(type="PATTERN", subject=p["id"], raw=p["summary"], source=src,
                          analysis=f"{p['kind']} encoded {ENCODING_VERSION}; underlying evidence class {p['evidence_class']}",
                          evidence_class="INFERRED", confidence=0.2, origin="primary", tags=[p["kind"], p["subject"]],
                          relationships=[{"to": x.get("id") or x.get("source") or x.get("run") or "", "why": f"extracted from {x['record']}"}
                                         for x in p["provenance"][:8]],
                          timestamp=now_iso(), payload={"pattern": p, "encoding": enc})
        return {"pattern": p, "encoding": enc}

    def set_status(self, pattern_id: str, column: str, why: str, by_source: str = "") -> dict:
        """Board moves are appended, never edited. CONFIRMED needs a new source ref (no silent promotion)."""
        if column not in COLUMNS:
            raise ValueError(f"column {column!r} not in {COLUMNS}")
        if pattern_id not in self.ids():
            raise ValueError(f"unknown pattern {pattern_id}")
        if column == "CONFIRMED":
            src = (by_source or "").strip()
            if not src or src.startswith(("pat:", "resonance", "score")):
                raise ev.SilentPromotion("CONFIRMED needs a NEW source url/ref; a resonance score or another pattern is never proof (kernel §7)")
        return self.store._append({"record": "board", "id": pattern_id, "column": column, "why": why, "source": by_source,
                                   "timestamp": now_iso()})

    def propose(self, row: dict) -> Optional[dict]:
        """Store a match's proposal as a CLAIM in HYPOTHESIS state (append-only). Returns the stored item."""
        pr = row.get("proposal")
        if not pr:
            return None
        claim = ev.Claim(id="hyp:" + _sha([row["a"], row["b"]])[:10], text=pr["hypothesis"], state="HYPOTHESIS")
        subj = claim.id
        if any(it["subject"] == subj for it in self.store._items().values()):
            return None
        return self.store.upload(type="CLAIM", subject=subj, raw=pr["hypothesis"], evidence_class="HYPOTHESIS", confidence=0.0,
                                 origin="primary", source={"kind": "resonance-match", "ref": f"{row['a']}~{row['b']}"},
                                 analysis=f"score {row['score']} vs noise floor {row['noise_floor']}; pivot: {pr['pivot']}; disconfirm: {pr['disconfirm']}",
                                 relationships=[{"to": row["a"], "why": "resonance match (measured similarity)"},
                                                {"to": row["b"], "why": "resonance match (measured similarity)"}],
                                 tags=["HYPOTHESIS", "resonance"], timestamp=now_iso())

    @staticmethod
    def promote_hypothesis(text: str, to_state: str, new_source_ids: Optional[list[str]] = None) -> "ev.Claim":
        """The only promotion path: through evidence.Claim, which refuses without a NEW cited source."""
        c = ev.Claim(id="hyp:tmp", text=text, state="HYPOTHESIS")
        c.set_state(to_state, "resonance proposal tested", new_source_ids=list(new_source_ids or []))
        return c

    def board_events(self) -> list[dict]:
        return [l for l in self.store._lines if l.get("record") == "board"]

    def recall_by_glyph(self, query, k: int = 8) -> list[dict]:
        """Glyph-space recall: candidates come from the inverted radical index (shared radicals),
        ranked by IDF-weighted radical/stroke overlap. `query` = glyph text, a Glyph, or a pattern id."""
        field = self.patterns()
        if not field:
            return []
        ctx = glyph_context(field)
        if isinstance(query, str) and query.startswith("pat:"):
            g, excl = ctx["glyphs"].get(query), query
            if g is None:
                return []
        else:
            g, excl = (GL.parse(query) if isinstance(query, str) else query), None
        rows = ctx["index"].query(g, k=k, exclude=excl, weights=ctx["idf"])
        by = {x["pattern"]["id"]: x["pattern"] for x in field}
        for r in rows:
            pt = by[r["key"]]
            r.update(subject=pt["subject"], kind=pt["kind"], summary=pt["summary"][:200], above_floor=r["glyph"] > ctx["floor"]["floor"],
                     floor=ctx["floor"]["floor"], label="NEAR MATCH (glyph-space)" if r["glyph"] < 1.0 else "EXACT SHAPE (glyph-space)")
        return rows


# ------------------------------------------------------------------ matching
def glyph_context(field: list[dict]) -> dict:
    """Glyph-space view of a field: one logoform per pattern, IDF weights, shuffled-radical floor, inverted index."""
    gmap = {x["pattern"]["id"]: GL.glyph_for_pattern(x["pattern"]) for x in field}
    ordered = [gmap[k] for k in sorted(gmap)]
    weights = GL.idf(ordered)
    idx = GL.GlyphIndex()
    for k in sorted(gmap):
        idx.add(k, gmap[k])
    return {"glyphs": gmap, "idf": weights, "floor": GL.glyph_noise_floor(ordered), "index": idx,
            "patterns": [x["pattern"] for x in field]}


def match(target: dict, field: list[dict], floor: float, top: int = 8, gctx: Optional[dict] = None) -> list[dict]:
    """Rank stored patterns against one pattern. Returns measured score, shared features, WHY question.

    With gctx (glyph_context) each row also carries the glyph-space channel: IDF-weighted shared
    radicals + shared strokes vs a shuffled-radical floor. The structural score still decides
    above_floor/proposals; glyph-space adds SHARED RADICALS (why they look related) and `channels`."""
    p, e = target["pattern"], target["encoding"]
    rows = []
    for other in field:
        q = other["pattern"]
        if q["id"] == p["id"]:
            continue
        sim = similarity(e, other["encoding"])
        sh = shared_features(p, q, e, other["encoding"])
        row = {"a": p["id"], "b": q["id"], "a_subject": p["subject"], "b_subject": q["subject"], "kind_a": p["kind"], "kind_b": q["kind"],
               **sim, "noise_floor": floor, "margin": round(sim["score"] - floor, 4), "above_floor": sim["score"] > floor,
               "shared_features": sh, "why_connected": why_question(p, q, sh)}
        if gctx:
            ga, gb = gctx["glyphs"][p["id"]], gctx["glyphs"][q["id"]]
            gs = GL.similarity(ga, gb, gctx["idf"])
            gf = gctx["floor"]["floor"]
            row["glyph"] = {"score": gs["glyph"], "floor": gf, "above_floor": gs["glyph"] > gf, "a": GL.serialize(ga), "b": GL.serialize(gb),
                            "shared_radicals": gs["shared_radicals"], "shared_strokes": gs["shared_strokes"]}
            row["channels"] = ("BOTH" if row["above_floor"] and gs["glyph"] > gf else "STRUCTURAL_ONLY" if row["above_floor"]
                               else "GLYPH_ONLY" if gs["glyph"] > gf else "NONE")
        if row["above_floor"] and p["subject"] != q["subject"]:
            same = {o["pattern"]["subject"] for o in field if similarity(e, o["encoding"])["score"] > floor}
            subjects = {o["pattern"]["subject"] for o in field}
            row["base_rate"] = {"subjects_with_shape": len(same), "subjects_in_field": len(subjects),
                                "note": "shape is on most subjects in the field: likely base rate, weak signal" if len(same) > 0.5 * len(subjects)
                                else "shape is uncommon in this field"}
            row["proposal"] = {"label": "HYPOTHESIS", "promoted": False,
                               "hypothesis": f"The {p['kind'].lower().replace('_', ' ')} at {p['subject']} and at {q['subject']} have one shared cause.",
                               "pivot": f"Pull the primary record for both ({p['subject']}, {q['subject']}) and compare dates, actors, office/fee events.",
                               "disconfirm": "Find a third comparable record WITHOUT the shape; if the shape is common, the match is base-rate, not signal."}
            if gctx:
                cg = GL.compound_for_match(p, q, gctx["patterns"])
                row["proposal"]["compound_glyph"] = GL.serialize(cg)
                row["proposal"]["compound_gloss"] = GL.gloss(cg)
        rows.append(row)
    rows.sort(key=lambda r: (-r["score"], r["b"]))
    return rows[:top]


# ------------------------------------------------------------------ whole field: clustering
def cluster(encs: list[dict], threshold: float) -> list[int]:
    """Average-linkage agglomerative clustering on cosine similarity; merge while linkage > threshold. Deterministic."""
    n = len(encs)
    U = np.array([e["unit"] for e in encs]) if n else np.zeros((0, 1))
    S = U @ U.T
    groups = [[i] for i in range(n)]
    while len(groups) > 1:
        best, bi, bj = -2.0, -1, -1
        for i in range(len(groups)):
            for j in range(i + 1, len(groups)):
                link = float(S[np.ix_(groups[i], groups[j])].mean())
                if link > best:
                    best, bi, bj = link, i, j
        if best <= threshold:
            break
        groups[bi] = sorted(groups[bi] + groups[bj])
        del groups[bj]
    lab = [0] * n
    for k, gp in enumerate(sorted(groups, key=lambda g: g[0])):
        for i in gp:
            lab[i] = k
    return lab


def _project(encs: list[dict]) -> np.ndarray:
    U = np.array([e["unit"] for e in encs])
    if len(U) < 2:
        return np.zeros((len(U), 2))
    X = U - U.mean(axis=0)
    _, _, vt = np.linalg.svd(X, full_matrices=False)
    P = X @ vt[:2].T
    for k in range(P.shape[1]):  # sign convention so the layout is deterministic
        if P[np.argmax(np.abs(P[:, k])), k] < 0:
            P[:, k] *= -1
    return P


_PALETTE = [(240, 200, 120), (120, 200, 240), (200, 140, 240), (140, 230, 160), (240, 130, 130), (230, 230, 120),
            (130, 160, 240), (240, 170, 210), (170, 240, 230), (200, 200, 200)]


def render_constellation(items: list[dict], labels: list[int], edges: list[dict], path: Path, title: str) -> None:
    from PIL import Image, ImageDraw
    W = H = 1100
    P = _project([x["encoding"] for x in items])
    img = Image.new("RGB", (W, H), (6, 8, 14))
    dr = ImageDraw.Draw(img)
    pad = 120
    if len(P):
        mn, mx = P.min(axis=0), P.max(axis=0)
        span = np.where((mx - mn) > 1e-9, mx - mn, 1.0)
        pts = [(int(pad + (x - mn[0]) / span[0] * (W - 2 * pad)), int(pad + (y - mn[1]) / span[1] * (H - 2 * pad))) for x, y in P]
    else:
        pts = []
    idx = {x["pattern"]["id"]: i for i, x in enumerate(items)}
    for e in edges:  # resonant links above the floor, brightness ∝ margin
        i, j = idx.get(e["a"]), idx.get(e["b"])
        if i is None or j is None:
            continue
        a = max(60, min(255, int(80 + 600 * e["margin"])))
        dr.line([pts[i], pts[j]], fill=(a, a, int(a * 0.8)), width=2)
    for i, (x, y) in enumerate(pts):
        c = _PALETTE[labels[i] % len(_PALETTE)]
        dr.ellipse((x - 7, y - 7, x + 7, y + 7), fill=c)
        p = items[i]["pattern"]
        dr.text((x + 10, y - 6), f"{p['kind'][:4]} {p['subject'][:28]}", fill=(170, 180, 195))
    dr.text((16, 14), title[:110], fill=(220, 220, 230))
    dr.text((16, 34), "layout: 2-D SVD projection of wrap-safe spectral vectors; colour = cluster; line = similarity above noise floor",
            fill=(130, 140, 155))
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path)


def glyph_svg(enc: dict, title: str) -> str:
    """Vector version of the epicycle glyph (same maths as anchors.render_glyph)."""
    mag, ph = np.array(enc["spiral"]["magnitude"]), np.array(enc["spiral"]["phase"])
    order = np.argsort(mag[1:])[::-1][: anchors.EPICYCLES] + 1
    r = mag[order]
    r = r / (r.sum() or 1.0)
    pts = []
    for i in range(720):
        t = 2 * math.pi * i / 719
        pts.append((float(np.sum(r * np.cos(order * t + ph[order]))), float(np.sum(r * np.sin(order * t + ph[order])))))
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    sp = max(max(xs) - min(xs), max(ys) - min(ys), 1e-9)
    cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    d = " ".join(f"{'M' if i == 0 else 'L'}{(x - cx) / sp * 560 + 320:.1f},{(y - cy) / sp * 560 + 320:.1f}" for i, (x, y) in enumerate(pts))
    t = re.sub(r"[<>&\"]", "", title)[:70]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 640" width="640" height="640">'
            f'<rect width="640" height="640" fill="#080a10"/><path d="{d}" fill="none" stroke="#dcc88c" stroke-width="1.6"/>'
            f'<text x="12" y="22" fill="#b4bec8" font-family="monospace" font-size="13">{t}</text></svg>')


# ------------------------------------------------------------------ kanban
def board_column(item: dict, best: Optional[dict], events: list[dict]) -> tuple[str, str]:
    pid = item["pattern"]["id"]
    ev = [e for e in events if e["id"] == pid]
    if ev:
        return ev[-1]["column"], f"operator move: {ev[-1]['why']}"
    p = item["pattern"]
    if p["kind"] == "CLAIM_GRADE" and p["shape"].get("grade") == "DISPROVEN":
        return "KILLED", "claim graded DISPROVEN"
    if p["kind"] == "CONTRADICTION_SHAPE" and "OPEN" in str(p["shape"].get("status")):
        return "TESTING", "open contradiction: both sides preserved, resolution needs the USPTO record"
    # RESONANT MATCH only when the hit is above the floor AND uncommon in the field (or a rare
    # structural kind). Base-rate same-kind noise stays in PATTERN with the score noted.
    if best and best.get("above_floor"):
        br = (best.get("base_rate") or {})
        uncommon = "uncommon" in (br.get("note") or "")
        rare_kind = p["kind"] in ("CONTRADICTION_SHAPE", "COOCCURRENCE_MOTIF", "TERMINOLOGY_DRIFT")
        if uncommon or rare_kind:
            return "RESONANT MATCH", f"best match {best['b_subject']} score {best['score']} > floor {best['noise_floor']} ({br.get('note','')})"
        return "PATTERN", f"above floor vs {best['b_subject']} (score {best['score']}) but base-rate in this field — not auto-promoted to RESONANT MATCH"
    if p["kind"] == "CLAIM_GRADE" and p["shape"].get("support_chains", 0) == 0:
        return "SIGNAL", "no support chain yet"
    return "PATTERN", "encoded; no match above the noise floor"


def render_board_html(board: dict) -> str:
    import html as H
    cols = []
    for c in COLUMNS:
        cards = []
        for card in board["columns"][c]:
            m = card.get("best_match") or {}
            mline = (f"<div class='m'>↔ {H.escape(m.get('b_subject', ''))} · score {m.get('score')} vs floor {m.get('noise_floor')}"
                     f"{' · <b>HYPOTHESIS</b>' if m.get('proposal') else ''}</div>") if m else ""
            q = f"<div class='q'>{H.escape(m.get('why_connected', ''))}</div>" if m.get("above_floor") else ""
            g = f"<img src='{H.escape(card['glyph_rel'])}' alt='glyph'>" if card.get("glyph_rel") else ""
            if card.get("logoform_rel"):
                g += f"<img class='lf' src='{H.escape(card['logoform_rel'])}' alt='logoform' title='{H.escape(card.get('logoform', ''))}'>"
            lf = (f"<div class='lg'>⟦{H.escape(card['logoform'])}⟧</div>" if card.get("logoform") else "")
            gm = m.get("glyph") or {}
            if gm:
                mline += (f"<div class='lg'>glyph {gm.get('score')} vs floor {gm.get('floor')} · {H.escape(m.get('channels', ''))} · shared radicals "
                          f"{H.escape(', '.join(gm.get('shared_radicals') or []) or '—')}</div>")
            if (m.get("proposal") or {}).get("compound_glyph"):
                mline += f"<div class='lg'>compound ⟦{H.escape(m['proposal']['compound_glyph'])}⟧</div>"
            cards.append(f"<div class='card k-{card['kind']}'>{g}<div class='t'>{H.escape(card['kind'])}</div>"
                         f"<div class='s'>{H.escape(card['summary'][:220])}</div>{lf}<div class='r'>{H.escape(card['reason'])}</div>{mline}{q}"
                         f"<div class='p'>{H.escape(card['id'])} · {H.escape(card['evidence_class'])} evidence · {len(card['provenance'])} prov</div></div>")
        cols.append(f"<section><h2>{c} <span>{len(board['columns'][c])}</span></h2>{''.join(cards)}</section>")
    nf = board["noise_floor"]
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>AXIOS pattern board — {H.escape(board['target'])}</title>
<style>body{{background:#07090f;color:#d6dbe4;font:13px/1.4 ui-monospace,monospace;margin:0;padding:16px}}
h1{{font-size:16px}}.note{{color:#8a95a8;max-width:1100px}}main{{display:grid;grid-template-columns:repeat(6,minmax(220px,1fr));gap:10px}}
section{{background:#0d111b;border:1px solid #1c2333;border-radius:6px;padding:8px}}h2{{font-size:12px;letter-spacing:.08em;color:#e4c98a}}
h2 span{{color:#7d8799}}.card{{background:#121827;border:1px solid #232c40;border-radius:5px;padding:7px;margin:7px 0}}
.card img{{width:64px;height:64px;float:right;margin-left:6px}}.t{{color:#9fc6ff;font-size:11px}}.r{{color:#9aa3b5;font-size:11px;margin-top:3px}}
.m{{color:#e6d08f;font-size:11px;margin-top:3px}}.lg{{color:#8fe3b0;font-size:10px;margin-top:3px;word-break:break-all}}
.card img.lf{{background:#080a10;border:1px solid #1f283a}}.q{{color:#c7a6ff;font-size:11px;margin-top:3px}}.p{{color:#5f6a7f;font-size:10px;margin-top:4px;clear:both}}</style>
</head><body><h1>AXIOS // PATTERN_BOARD :: {H.escape(board['target'])}</h1>
<p class="note">Similarity matching over encoded structural features. Scores are cosine similarity of wrap-safe spectral vectors; noise floor
{nf['floor']} = q{nf.get('quantile')} of {nf.get('trials')} shuffled baselines. Matches above the floor are proposals labelled HYPOTHESIS — never promoted.
Glyphs and tones are representations of the feature spectrum, not physics. Logoforms (AXIOGLYPH, docs/truth-lens/GLYPHS.md) are
compositions of evidence/pattern radicals; glyph-space scores are IDF-weighted shared radicals vs a shuffled-radical floor
{H.escape(str((board.get('glyph_space') or {}).get('floor', {}).get('floor', '—')))} — they shape retrieval, not truth. Generated {H.escape(board['generated_at'])}. Credit: {H.escape(CREDIT)}</p>
<main>{''.join(cols)}</main></body></html>"""


# ------------------------------------------------------------------ glyph-space summary
def glyph_summary(field: list[dict], gctx: dict, matches: list[dict], top: int = 20, structural_floor: Optional[float] = None) -> dict:
    """What glyph-space adds: logoform vocabulary of the field, attested lexemes, minted compounds for
    structural matches, and GLYPH-ONLY echoes (shared radicals, structural score below its floor) as questions."""
    gmap, gf = gctx["glyphs"], gctx["floor"]["floor"]
    vocab: dict[str, list[str]] = {}
    for pid in sorted(gmap):
        vocab.setdefault(GL.serialize(gmap[pid]), []).append(pid)
    ids_ = sorted(gmap)
    by = {x["pattern"]["id"]: x for x in field}
    echoes = []
    seen_shapes = set()
    for i, a in enumerate(ids_):
        for b in ids_[i + 1:]:
            ga, gb = gmap[a], gmap[b]
            if GL.serialize(ga) == GL.serialize(gb):
                continue  # identical logoform = same thought shape, already grouped in vocab
            gs = GL.similarity(ga, gb, gctx["idf"])
            if gs["glyph"] <= gf:
                continue
            st = similarity(by[a]["encoding"], by[b]["encoding"])["score"]
            key = (GL.serialize(ga), GL.serialize(gb))
            if key in seen_shapes:
                continue
            seen_shapes.add(key)
            echoes.append({"a": a, "b": b, "a_subject": by[a]["pattern"]["subject"], "b_subject": by[b]["pattern"]["subject"],
                           "glyph": gs["glyph"], "structural": st, "a_glyph": key[0], "b_glyph": key[1],
                           "shared_radicals": gs["shared_radicals"], "label": "QUESTION (glyph echo, not a proposal)",
                           "channel": "GLYPH_ONLY" if structural_floor is not None and st <= structural_floor else "BOTH",
                           "why": f"Both are built from {', '.join(gs['shared_radicals'])}. Same mechanism, or the same kind of record?"})
    echoes.sort(key=lambda r: (-r["glyph"], r["a"], r["b"]))
    compounds = [{"a": m["a"], "b": m["b"], "compound": m["proposal"]["compound_glyph"], "gloss": m["proposal"]["compound_gloss"],
                  "score": m["score"], "label": "HYPOTHESIS"} for m in matches if (m.get("proposal") or {}).get("compound_glyph")]
    return {"version": GL.SCRIPT_VERSION, "floor": gctx["floor"], "n_patterns": len(gmap), "n_logoforms": len(vocab),
            "vocabulary": [{"glyph": k, "gloss": GL.gloss(GL.parse(k)), "patterns": v, "count": len(v)}
                           for k, v in sorted(vocab.items(), key=lambda kv: (-len(kv[1]), kv[0]))],
            "compounds": compounds, "glyph_echoes": echoes[:top], "n_glyph_echoes": len(echoes),
            "n_glyph_only_echoes": sum(1 for e in echoes if e["channel"] == "GLYPH_ONLY"),
            "attested": [[GL.serialize(gmap[pid]), pid] for pid in ids_] + [[c["compound"], f"{c['a']}~{c['b']}"] for c in compounds],
            "note": "Glyph-space shapes representation and retrieval. Echoes are questions; only structural matches make HYPOTHESIS proposals."}


# ------------------------------------------------------------------ full pipeline
def run_field(patterns: list[dict], out: Path, memory_path: Path, target: str, embed: bool = False, render: bool = True) -> dict:
    out = Path(out)
    (out / "glyphs").mkdir(parents=True, exist_ok=True)
    (out / "tones").mkdir(parents=True, exist_ok=True)
    rm = ResonanceMemory(memory_path)
    for p in patterns:
        rm.remember(p, encode(p, embed=embed))
    field = rm.patterns()
    field.sort(key=lambda x: x["pattern"]["id"])
    encs, pats = [x["encoding"] for x in field], [x["pattern"] for x in field]
    nf = noise_floor(encs, pats)
    pf = perturbation_floor(encs, pats)
    floor = nf["floor"]
    gctx = glyph_context(field)
    matches, best = [], {}
    for x in field:
        ms = match(x, field, floor, gctx=gctx)
        for m in ms:
            if m["above_floor"] and m["a"] < m["b"]:
                matches.append(m)
                rm.propose(m)
        best[x["pattern"]["id"]] = ms[0] if ms else None
    labels = cluster(encs, floor)
    events = rm.board_events()
    board = {"target": target, "generated_at": now_iso(), "credit": CREDIT, "noise_floor": nf, "cross_kind_baseline": pf,
             "columns": {c: [] for c in COLUMNS}, "n_patterns": len(field), "glyph_space": {"floor": gctx["floor"]}}
    if render:
        (out / "logoforms").mkdir(parents=True, exist_ok=True)
    for x, lab in zip(field, labels):
        p, e = x["pattern"], x["encoding"]
        stem = p["id"].replace(":", "_")
        if render:
            anchors.render_glyph(e["spiral"]["magnitude"], e["spiral"]["phase"], out / "glyphs" / f"{stem}.png", title=f"{p['kind'][:12]} {p['subject'][:30]}")
            (out / "glyphs" / f"{stem}.svg").write_text(glyph_svg(e, f"{p['kind']} {p['subject']}"))
            anchors.render_wav(e["spiral"]["magnitude"], out / "tones" / f"{stem}.wav", seconds=1.2)
            (out / "logoforms" / f"{stem}.svg").write_text(GL.to_svg(gctx["glyphs"][p["id"]], title=f"{p['kind']} {GL.serialize(gctx['glyphs'][p['id']])}"))
        col, why = board_column(x, best.get(p["id"]), events)
        board["columns"][col].append({"id": p["id"], "kind": p["kind"], "subject": p["subject"], "summary": p["summary"], "reason": why,
                                      "cluster": lab, "evidence_class": p["evidence_class"], "provenance": p["provenance"],
                                      "best_match": best.get(p["id"]), "glyph_rel": f"glyphs/{stem}.png", "tone_rel": f"tones/{stem}.wav",
                                      "tone": {"partials": anchors.tone_partials(e["spiral"]["magnitude"]), "seconds": 1.2,
                                               "mapping": "strongest non-DC bins -> 110*2^((bin mod 24)/12) Hz (representation, not physics)"},
                                      "embedding_basis": e["embedding"]["basis"], "logoform": GL.serialize(gctx["glyphs"][p["id"]]),
                                      "logoform_gloss": GL.gloss(gctx["glyphs"][p["id"]]), "logoform_rel": f"logoforms/{stem}.svg",
                                      "radicals": sorted(GL.radical_set(gctx["glyphs"][p["id"]]))})
    clusters = {}
    for x, lab in zip(field, labels):
        clusters.setdefault(lab, []).append(x["pattern"]["id"])
    summary = {"target": target, "generated_at": board["generated_at"], "n_patterns": len(field),
               "kinds": {k: sum(1 for p in pats if p["kind"] == k) for k in PATTERN_KINDS}, "noise_floor": nf, "cross_kind_baseline": pf,
               "matches_above_floor": sorted(matches, key=lambda m: -m["score"]), "clusters": clusters,
               "memory": {"file": str(memory_path), "chain": rm.store.verify_chain()},
               "embedding": sorted({x["encoding"]["embedding"]["basis"] for x in field}),
               "glyph_space": glyph_summary(field, gctx, matches, structural_floor=floor)}
    board["glyph_space"] = summary["glyph_space"]
    (out / "board.json").write_text(json.dumps(board, indent=2, ensure_ascii=False))
    (out / "glyph_space.json").write_text(json.dumps(summary["glyph_space"], indent=2, ensure_ascii=False))
    (out / "board.html").write_text(render_board_html(board))
    (out / "field.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False))
    if render:
        render_constellation(field, labels, matches, out / "constellation.png",
                             f"AXIOS constellation :: {target} — {len(field)} patterns, {len(clusters)} clusters, floor {floor}")
        # song of the case: one tone per pattern, ordered by cluster then id
        order = sorted(range(len(field)), key=lambda i: (labels[i], field[i]["pattern"]["id"]))
        anchors.stitch_wavs([out / "tones" / f"{field[i]['pattern']['id'].replace(':', '_')}.wav" for i in order], out / "case_song.wav", gap_seconds=0.12)
    return summary
