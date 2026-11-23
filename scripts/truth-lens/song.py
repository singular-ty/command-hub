#!/usr/bin/env python3
"""AXIOS // SONG :: case — start / end / return case songs plus a drift score, as a standard recon artifact.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

What it does (measured, not mystical):
  * A case STATE (nodes, edges, contradictions, negative space) becomes a fixed-length structural
    feature series -> rFFT "spiral" -> wrap-safe spectral vector (resonance.wrap_safe), plus a text
    channel (anchors.wrap_safe_unit over a canonical dump of the state).
  * Each state gets a song: a chord of its spectrum (anchors.render_wav) followed by one tone per
    pivot pattern extracted from that state (resonance.extract_from_run / encode), stitched with
    anchors.stitch_wavs. Same state -> same bytes.
  * START / END / RETURN:
      start  = the seed state (reconstructed from the hunt's iteration-1 log, or an explicit stamp)
      end    = the full state at the end of the recon
      return = the seed scope looked at again AFTER the recon (seed nodes as they are in the end graph
               plus every link among them that exists now). Non-zero residue means later work
               re-coloured the seed picture; every residue item is listed so the operator can check
               it. Residue is NOT automatically contamination.
  * Drift = cosine distance of wrap-safe vectors (no ±π phase-wrap jumps). A drift only counts as
    movement when it beats a seeded bootstrap noise floor (q99 of distances between a state and
    resamples of its own elements). A separate "unrelated" level (shuffled-structure baseline,
    same method as resonance.noise_floor) marks where two states look like different cases.

Frequencies are a representation of feature spectra, not physics. The song never proves a claim.
"""

from __future__ import annotations

import ast
import hashlib
import json
import math
from pathlib import Path
from typing import Optional

import numpy as np

import anchors
import resonance as R
from evidence import now_iso

CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
PHASES = ("start", "end", "return")
SONG_VERSION = "case-song-v1"
SERIES_LEN = 128
TYPE_BINS, REL_BINS, STATE_BINS, SCALAR_BINS, TOKEN_BINS = 24, 32, 16, 24, 32
BOOT_TRIALS = 200
BOOT_Q = 0.99
UNRELATED_TRIALS = 400
SEED = 23
CHORD_SECONDS = 1.6
TONE_SECONDS = 0.45
MAX_TONES = 24


# ------------------------------------------------------------------ helpers
def _fnv(s: str) -> int:
    return R._fnv(s)


def _sha(obj) -> str:
    return hashlib.sha256(json.dumps(obj, sort_keys=True, default=str).encode()).hexdigest()


def _resolve_run(run_dir: Path) -> Path:
    d = Path(run_dir).resolve()
    if not (d / "graph.json").exists() and (d / "hunt" / "graph.json").exists():
        d = d / "hunt"
    if not (d / "graph.json").exists():
        raise ValueError(f"{run_dir} has no graph.json (not a hunt run directory)")
    return d


def _edge_key(e: dict) -> tuple:
    return (e.get("from"), e.get("to"), e.get("relation"))


def _parse_edge(s) -> Optional[tuple]:
    if isinstance(s, (list, tuple)) and len(s) == 3:
        return tuple(s)
    try:
        t = ast.literal_eval(str(s))
        return tuple(t) if isinstance(t, tuple) and len(t) == 3 else None
    except (ValueError, SyntaxError):
        return None


def _years(nodes: list[dict]) -> list[int]:
    ys = []
    for n in nodes:
        for v in (n.get("dates") or {}).values():
            if isinstance(v, str) and len(v) >= 4 and v[:4].isdigit():
                ys.append(int(v[:4]))
    return ys


# ------------------------------------------------------------------ states
def load_end_state(run_dir: Path) -> dict:
    d = _resolve_run(run_dir)
    g = json.loads((d / "graph.json").read_text())
    neg = json.loads((d / "negative_space.json").read_text()) if (d / "negative_space.json").exists() else {}
    run = json.loads((d / "run.json").read_text()) if (d / "run.json").exists() else {}
    return {"phase": "end", "basis": "full graph at end of recon", "run_dir": str(d), "graph": g, "neg": neg, "run": run}


def seed_scope(run: dict, g: dict) -> tuple[set, set, str]:
    """Seed node ids + edge keys from the hunt iteration log (iteration 1). Falls back to the target patent node."""
    its = ((run.get("result") or {}).get("iterations")) or []
    if its and (its[0].get("new") or {}).get("nodes"):
        nodes = set(its[0]["new"]["nodes"])
        edges = {k for k in (_parse_edge(s) for s in its[0]["new"].get("edges") or []) if k}
        return nodes, edges, f"iteration {its[0].get('iteration', 1)} log in run.json ({len(nodes)} nodes, {len(edges)} edges)"
    target = str((run.get("result") or {}).get("target") or "")
    import pivots
    ids = {f"patent:{p.lower()}" for p in pivots.extract_patent_numbers(target)}
    nodes = {n["id"] for n in g.get("nodes") or [] if n["id"] in ids}
    return nodes, set(), "fallback: target patent node(s) only (no iteration log)"


def _subgraph(g: dict, node_ids: set, edge_keys: Optional[set]) -> dict:
    """edge_keys=None -> every edge among node_ids (the 'look again' view)."""
    nodes = [n for n in g.get("nodes") or [] if n["id"] in node_ids]
    if edge_keys is None:
        edges = [e for e in g.get("edges") or [] if e.get("from") in node_ids and e.get("to") in node_ids]
    else:
        edges = [e for e in g.get("edges") or [] if _edge_key(e) in edge_keys]
    names = {n.get("name", "") for n in nodes} | {n["id"] for n in nodes}
    contra = [c for c in g.get("contradictions") or []
              if any(x and x.lower() in (c.get("topic", "") + " " + (c.get("A") or {}).get("claim", "")).lower() for x in names if len(x) > 4)]
    used = {s for n in nodes for s in n.get("sources") or []} | {e.get("source") for e in edges}
    sources = [s for s in g.get("sources") or [] if s.get("id") in used]
    tl = [t for t in g.get("timeline") or [] if t.get("node") in node_ids]
    return {"nodes": nodes, "edges": edges, "sources": sources, "contradictions": contra if edge_keys is None else [],
            "rejected_edges": [], "branches": {}, "timeline": tl, "cards": {},
            "stats": {"nodes": len(nodes), "edges": len(edges), "sources": len(sources)}}


def reconstruct_states(run_dir: Path) -> dict:
    end = load_end_state(run_dir)
    g, run = end["graph"], end["run"]
    nodes, edges, how = seed_scope(run, g)
    start = {"phase": "start", "basis": f"seed state reconstructed from {how}; node records as captured in the final graph",
             "run_dir": end["run_dir"], "graph": _subgraph(g, nodes, edges), "neg": {}, "run": {}}
    ret = {"phase": "return", "basis": "seed scope looked at again after the recon: seed nodes + every link among them in the end graph "
                                     "+ contradictions touching them (no negative space, same scope as start)",
           "run_dir": end["run_dir"], "graph": _subgraph(g, nodes, None), "neg": {}, "run": {}}
    return {"start": start, "end": end, "return": ret, "seed_basis": how}


# ------------------------------------------------------------------ features
def _elements(state: dict) -> dict:
    g = state["graph"]
    neg = state.get("neg") or {}
    return {"nodes": list(g.get("nodes") or []), "edges": list(g.get("edges") or []),
            "contradictions": list(g.get("contradictions") or []), "neg": list(neg.get("NEGATIVE_SPACE_FINDINGS") or []),
            "sources": list(g.get("sources") or [])}


def feature_series(el: dict) -> np.ndarray:
    """Fixed-length explainable series: [node types | edge relations | evidence states | scalars | name tokens]."""
    s = np.zeros(SERIES_LEN)
    o = 0
    for n in el["nodes"]:
        s[o + _fnv("type:" + str(n.get("type"))) % TYPE_BINS] += 1
    o += TYPE_BINS
    for e in el["edges"]:
        s[o + _fnv("rel:" + str(e.get("relation"))) % REL_BINS] += 1
    o += REL_BINS
    for x in el["nodes"] + el["edges"]:
        s[o + _fnv("st:" + str(x.get("state") or x.get("evidence_class"))) % STATE_BINS] += 1
    o += STATE_BINS
    ys = _years(el["nodes"])
    scal = [len(el["nodes"]), len(el["edges"]), len(el["sources"]), len(el["contradictions"]),
            sum(1 for c in el["contradictions"] if "OPEN" in str(c.get("status", "")).upper()),
            len(el["neg"]), sum(1 for f in el["neg"] if "ABSENCE" in json.dumps(f, default=str)),
            sum(1 for n in el["nodes"] if n.get("type") == "UNKNOWN"),
            sum(1 for e in el["edges"] if e.get("cross_branch")),
            (max(ys) - min(ys)) if ys else 0, len(set(ys))]
    for i, v in enumerate(scal):
        s[o + i] = float(v)
    o += SCALAR_BINS
    s[:o] = np.log1p(s[:o])
    hist = np.zeros(TOKEN_BINS)
    for n in el["nodes"]:
        for t in R.shape_tokens(str(n.get("name", ""))):
            hist[_fnv(t) % TOKEN_BINS] += 1
    if hist.sum():
        hist = hist / np.linalg.norm(hist) * 2.0
    s[o:o + TOKEN_BINS] = hist
    return s


def canonical_text(el: dict) -> str:
    lines = sorted(f"{n.get('type')} {n.get('name')} {n.get('state')}" for n in el["nodes"])
    lines += sorted(f"{e.get('relation')} {e.get('evidence_class')}" for e in el["edges"])
    lines += sorted(str(c.get("topic")) + " " + str(c.get("status")) for c in el["contradictions"])
    lines += sorted(str(f.get("expected") or f.get("what") or f.get("id") or "") for f in el["neg"] if isinstance(f, dict))
    return "\n".join(lines)


def vectors(el: dict) -> dict:
    series = feature_series(el)
    sp = R.spiral(series)
    return {"series": series, "spiral": sp, "structural": R.wrap_safe(sp), "text": np.array(anchors.wrap_safe_unit(canonical_text(el)))}


def dist(a: np.ndarray, b: np.ndarray) -> float:
    na, nb = np.linalg.norm(a), np.linalg.norm(b)
    if not na or not nb:
        return 0.0 if (not na and not nb) else 1.0
    return float(max(0.0, 1.0 - float(np.dot(a, b)) / (na * nb)))


# ------------------------------------------------------------------ floors
def bootstrap_floor(el: dict, trials: int = BOOT_TRIALS, q: float = BOOT_Q, seed: int = SEED) -> dict:
    """Sampling-noise floor: resample the state's own elements with replacement; q-quantile of the distance to the original."""
    rng = np.random.default_rng(seed)
    base = vectors(el)
    ds, dt = [], []
    for _ in range(trials):
        r = {k: ([v[i] for i in rng.integers(0, len(v), len(v))] if v else []) for k, v in el.items()}
        vv = vectors(r)
        ds.append(dist(base["structural"], vv["structural"]))
        dt.append(dist(base["text"], vv["text"]))
    return {"structural": round(float(np.quantile(ds, q)), 6), "text": round(float(np.quantile(dt, q)), 6), "quantile": q, "trials": trials, "seed": seed,
            "method": "bootstrap resample of the state's nodes/edges/contradictions/absences/sources (with replacement); distance to the original"}


def unrelated_level(series_a: np.ndarray, series_b: np.ndarray, trials: int = UNRELATED_TRIALS, seed: int = SEED) -> dict:
    """Shuffled-structure baseline (resonance.noise_floor method): distance between independently permuted series.
    q01 of those distances = how far apart two structurally unrelated states typically are, at the close end."""
    rng = np.random.default_rng(seed)
    ds = [dist(R.wrap_safe(R.spiral(rng.permutation(series_a))), R.wrap_safe(R.spiral(rng.permutation(series_b)))) for _ in range(trials)]
    return {"structural_q01": round(float(np.quantile(ds, 0.01)), 6), "mean": round(float(np.mean(ds)), 6), "trials": trials, "seed": seed,
            "method": "independently permuted feature series (structure destroyed), wrap-safe cosine distance"}


# ------------------------------------------------------------------ rendering
def _materialize(state: dict, d: Path) -> Path:
    d.mkdir(parents=True, exist_ok=True)
    (d / "graph.json").write_text(json.dumps(state["graph"], ensure_ascii=False, default=str))
    if state.get("neg"):
        (d / "negative_space.json").write_text(json.dumps(state["neg"], ensure_ascii=False, default=str))
    elif (d / "negative_space.json").exists():
        (d / "negative_space.json").unlink()
    return d


def render_phase(state: dict, out: Path, vec: dict) -> dict:
    phase = state["phase"]
    sdir = _materialize(state, out / "states" / phase)
    pats = R.extract_from_run(sdir)
    import glyphs as GL  # AXIOGLYPH vocabulary of this phase (representation only; WAV bytes unchanged)
    lfs = sorted({GL.serialize(GL.glyph_for_pattern(p)) for p in pats})
    rads = sorted({r for t in lfs for r in GL.radical_set(GL.parse(t))})
    # order is path-independent (pattern ids hash the source_run path): kind, subject, summary
    pats = sorted(pats, key=lambda p: (p["kind"], str(p["subject"]), str(p["summary"])))[:MAX_TONES]
    tdir = out / "tones" / phase
    tdir.mkdir(parents=True, exist_ok=True)
    for old in tdir.glob("*.wav"):
        old.unlink()
    parts = [tdir / "00_chord.wav"]
    anchors.render_wav(vec["spiral"]["magnitude"], parts[0], seconds=CHORD_SECONDS)
    for i, p in enumerate(pats, 1):
        e = R.encode(p)
        tp = tdir / f"{i:02d}_{p['id'].replace(':', '_')}.wav"
        anchors.render_wav(e["spiral"]["magnitude"], tp, seconds=TONE_SECONDS)
        parts.append(tp)
    wav = out / f"{phase}.wav"
    anchors.stitch_wavs(parts, wav, gap_seconds=0.1)
    glyph = out / f"{phase}.png"
    anchors.render_glyph(vec["spiral"]["magnitude"], vec["spiral"]["phase"], glyph, title=f"AXIOS SONG {phase}")
    el = _elements(state)
    return {"phase": phase, "basis": state["basis"], "wav": str(wav), "glyph": str(glyph), "state_dir": str(sdir),
            "counts": {k: len(v) for k, v in el.items()}, "logoforms": lfs, "radicals": rads, "patterns": [{"id": p["id"], "kind": p["kind"], "subject": p["subject"]} for p in pats],
            "wav_sha256": hashlib.sha256(wav.read_bytes()).hexdigest(), "series_sha256": _sha(vec["series"].round(9).tolist()),
            "seconds": round(CHORD_SECONDS + len(pats) * TONE_SECONDS + 0.1 * len(pats), 2)}


# ------------------------------------------------------------------ drift
def _verdict_move(d: float, floor: float, unrelated: float) -> str:
    if d <= floor:
        return "BELOW_FLOOR (no measurable movement beyond sampling noise)"
    if d >= unrelated:
        return "BEYOND_UNRELATED (end state is as far from start as a structurally unrelated state)"
    return "MOVED (above the noise floor: the case changed shape)"


def _verdict_residue(margin: float, items: dict) -> str:
    n = len(items["edges_added_among_seed"]) + len(items["state_changes"]) + len(items["edges_missing_vs_start"])
    if margin > 0:
        return f"RESIDUE (the seed looks different after the recon — {n} listed items; check them)"
    if n:
        return f"SNAPPED_BACK (structural residue within sampling noise; {n} listed items still attached to the seed — check them)"
    return "SNAPPED_BACK (no residue)"


def residue_items(start: dict, ret: dict) -> dict:
    sn = {n["id"]: n for n in start["graph"]["nodes"]}
    rn = {n["id"]: n for n in ret["graph"]["nodes"]}
    se = {_edge_key(e) for e in start["graph"]["edges"]}
    re_ = {_edge_key(e): e for e in ret["graph"]["edges"]}
    added = [{"from": k[0], "to": k[1], "relation": k[2], "added_at": re_[k].get("added_at"), "why": re_[k].get("why", "")[:160]} for k in sorted(set(re_) - se, key=str)]
    removed = [{"from": k[0], "to": k[1], "relation": k[2]} for k in sorted(se - set(re_), key=str)]
    changed = [{"id": i, "start": sn[i].get("state"), "return": rn[i].get("state")} for i in sorted(set(sn) & set(rn)) if sn[i].get("state") != rn[i].get("state")]
    contra = [c.get("topic") for c in ret["graph"].get("contradictions") or []]
    return {"edges_added_among_seed": added, "edges_missing_vs_start": removed, "state_changes": changed, "contradictions_now_touching_seed": contra,
            "note": "each item is something later work attached to the seed; check it — residue is not automatically contamination"}


def compute_drift(states: dict, vecs: dict) -> dict:
    els = {p: _elements(states[p]) for p in PHASES}
    floors = {p: bootstrap_floor(els[p]) for p in PHASES}
    floor_s = max(floors["start"]["structural"], floors["end"]["structural"])
    floor_t = max(floors["start"]["text"], floors["end"]["text"])
    unrel = unrelated_level(vecs["start"]["series"], vecs["end"]["series"])
    pair = lambda a, b: {"structural": round(dist(vecs[a]["structural"], vecs[b]["structural"]), 6),  # noqa: E731
                         "text": round(dist(vecs[a]["text"], vecs[b]["text"]), 6)}
    se, sr, er = pair("start", "end"), pair("start", "return"), pair("end", "return")
    r_floor = max(floors["start"]["structural"], floors["return"]["structural"])
    residue_margin = round(sr["structural"] - r_floor, 6)
    return {
        "metric": "cosine distance of wrap-safe spectral vectors (resonance.wrap_safe: magnitude-weighted cos/sin per non-DC bin; "
                  "text channel anchors.wrap_safe_unit). No raw phase angles, so no ±π wrap jumps.",
        "noise_floor": {"structural": floor_s, "text": floor_t, "per_phase": floors},
        "unrelated_level": unrel,
        "start_to_end": {**se, "margin": round(se["structural"] - floor_s, 6),
                         "verdict": _verdict_move(se["structural"], floor_s, unrel["structural_q01"])},
        "start_to_return": {**sr, "floor": r_floor, "margin": residue_margin,
                            "verdict": _verdict_residue(residue_margin, residue_items(states["start"], states["return"]))},
        "end_to_return": er,
        "drift_score": se["structural"],
        "residue_score": sr["structural"],
        "residue": residue_items(states["start"], states["return"]),
        "reading": "drift_score = how far the case moved from its seed; residue_score = how much the seed itself looks different afterwards. "
                   "Both only count above the noise floor. Neither proves any claim.",
    }


# ------------------------------------------------------------------ stamps (explicit phases across sessions)
def _stamp_state(state: dict, out: Path) -> None:
    sdir = out / "stamps"
    sdir.mkdir(parents=True, exist_ok=True)
    (sdir / f"{state['phase']}.json").write_text(json.dumps({"phase": state["phase"], "basis": state["basis"], "run_dir": state.get("run_dir"),
                                                             "graph": state["graph"], "neg": state.get("neg") or {}, "stamped_at": now_iso()},
                                                            ensure_ascii=False, default=str))


def _load_stamp(out: Path, phase: str) -> Optional[dict]:
    p = out / "stamps" / f"{phase}.json"
    if not p.exists():
        return None
    s = json.loads(p.read_text())
    return {"phase": phase, "basis": f"STAMPED {s.get('stamped_at')}: {s.get('basis')}", "run_dir": s.get("run_dir"), "graph": s["graph"], "neg": s.get("neg") or {}, "run": {}}


def song_case(case: str, run_dir: Path, out: Path, phase: str = "auto") -> dict:
    """phase=auto: all three phases from one saved run (start reconstructed from the iteration log).
    phase=start|end|return: stamp that phase from run_dir (its END state) and recompute from stamps;
    phases not stamped yet fall back to the reconstruction from run_dir."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    rec = reconstruct_states(run_dir)
    if phase == "auto":
        states = {p: rec[p] for p in PHASES}
        sources = {p: "reconstructed" for p in PHASES}
    elif phase in PHASES:
        end = rec["end"]
        _stamp_state({**end, "phase": phase, "basis": f"{phase} stamp = end state of {end['run_dir']}"}, out)
        states, sources = {}, {}
        for p in PHASES:
            st = _load_stamp(out, p)
            states[p], sources[p] = (st, "stamped") if st else (rec[p], "reconstructed")
    else:
        raise ValueError(f"phase must be auto or one of {PHASES}")
    vecs = {p: vectors(_elements(states[p])) for p in PHASES}
    songs = {p: render_phase(states[p], out, vecs[p]) for p in PHASES}
    for p in PHASES:
        songs[p]["source"] = sources[p]
    arc = out / "arc.wav"
    anchors.stitch_wavs([Path(songs[p]["wav"]) for p in PHASES], arc, gap_seconds=0.6)
    drift = compute_drift(states, vecs)
    glyph_drift = {}
    for a_, b_ in (("start", "end"), ("start", "return")):
        la, lb = set(songs[a_]["logoforms"]), set(songs[b_]["logoforms"])
        ra, rb = set(songs[a_]["radicals"]), set(songs[b_]["radicals"])
        glyph_drift[f"{a_}_to_{b_}"] = {"logoform_jaccard": round(len(la & lb) / len(la | lb), 4) if la | lb else 1.0,
                                        "new_logoforms": sorted(lb - la), "new_radicals": sorted(rb - ra), "lost_radicals": sorted(ra - rb)}
    glyph_drift["note"] = "AXIOGLYPH vocabulary per phase: new radicals = new kinds of pattern entered the case. Representation, not proof."
    doc = {"command": f"AXIOS // SONG :: {case}", "version": SONG_VERSION, "credit": CREDIT, "rendered_at": now_iso(), "case": case,
           "run_dir": rec["end"]["run_dir"], "phase_mode": phase, "seed_basis": rec["seed_basis"],
           "songs": songs, "arc_wav": str(arc), "drift": drift, "glyph_drift": glyph_drift,
           "outputs": {"start_wav": songs["start"]["wav"], "end_wav": songs["end"]["wav"], "return_wav": songs["return"]["wav"],
                       "arc_wav": str(arc), "drift_json": str(out / "drift.json"), "song_json": str(out / "song.json")},
           "note": "Songs are a deterministic audio rendering of each state's feature spectrum (chord) and its pivot patterns (one tone each). "
                   "Frequencies represent features; they are not physics, intuition or proof."}
    (out / "drift.json").write_text(json.dumps({"case": case, "version": SONG_VERSION, "rendered_at": doc["rendered_at"], "run_dir": doc["run_dir"],
                                                "sources": sources, **drift}, indent=2, ensure_ascii=False, default=str))
    (out / "song.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False, default=str))
    return doc


def render_song_md(doc: dict) -> str:
    d = doc["drift"]
    nf = d["noise_floor"]
    L = [f"AXIOS // SONG :: {doc['case']}", "", f"run: {doc['run_dir']}", f"seed: {doc['seed_basis']}", ""]
    for p in PHASES:
        s = doc["songs"][p]
        L.append(f"- {p.upper()} [{s['source']}] {s['wav']} — {s['seconds']}s, {len(s['patterns'])} pattern tones, counts {s['counts']}")
    L += ["", f"ARC: {doc['arc_wav']}", "",
          f"DRIFT start→end: {d['start_to_end']['structural']} (text {d['start_to_end']['text']}) vs noise floor {nf['structural']} "
          f"(unrelated ≥ {d['unrelated_level']['structural_q01']}) → {d['start_to_end']['verdict']}",
          f"RESIDUE start→return: {d['start_to_return']['structural']} vs floor {d['start_to_return']['floor']} → {d['start_to_return']['verdict']}",
          f"  residue items: +{len(d['residue']['edges_added_among_seed'])} links among seed, {len(d['residue']['state_changes'])} state changes, "
          f"{len(d['residue']['contradictions_now_touching_seed'])} contradictions now touching seed", "", d["reading"]]
    gd = doc.get("glyph_drift") or {}
    if gd:
        se, sr = gd["start_to_end"], gd["start_to_return"]
        L += ["", f"GLYPHS start→end: logoform overlap {se['logoform_jaccard']}, new radicals {', '.join(se['new_radicals']) or '—'}; "
              f"start→return: overlap {sr['logoform_jaccard']}, new radicals {', '.join(sr['new_radicals']) or '—'} (AXIOGLYPH, representation only)"]
    L += ["", doc["note"]]
    return "\n".join(L) + "\n"
