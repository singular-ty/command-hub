#!/usr/bin/env python3
"""Operator-degradation canary detector.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

    python3 canary.py ingest            # historical captures -> log (idempotent)
    python3 canary.py run [--engines …] # live paired queries -> log
    python3 canary.py report            # summary + change points

Each canary is a pair: an operator query and its plain twin (same words, no
operators). Per engine/egress/time we record per-operator compliance (verifier),
Jaccard and RBO against the twin, and any block / CAPTCHA / 429. Classes:

  (c_min = compliance of the worst verifiable operator in the query)
  HONORED       c_min >= 0.9
  IGNORED       c_min < 0.5 and the list is ~ the plain twin (J >= 0.5 or RBO >= 0.5)
  PARTIAL       0.5 <= c_min < 0.9
  DEGRADED      c_min < 0.5 but the twin is missing or unlike the list
                (operators disobeyed; "same as plain" not shown)
  EMPTY         engine answered with zero results (cannot judge)
  UNVERIFIABLE  results present but no operator could be checked (e.g. intext: on snippets)
  BLOCKED       CAPTCHA / access denied / 403 / 429 / suspended

What this can prove: that an engine, from a given egress, at a given time, did
or did not obey an operator, with the result lists as evidence. What it cannot
prove alone: who or what flipped a switch, or why.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from metrics import canonicalize_url, jaccard, rbo_extrapolated, registrable_host  # noqa: E402
from operator_parser import parse, plain_core  # noqa: E402
from verifier import score  # noqa: E402

DELIV = Path(os.environ.get("TRUTH_LENS_DELIVERABLES", "/workspace/deliverables/truth-lens"))
LOG = Path(os.environ.get("CANARY_LOG", str(DELIV / "opsearch" / "canary.jsonl")))

# Canary set: Tumbleweed patents queries (FACTS.json TW-Q04/Q38/Q12/Q07) and the
# round-2 Google operator captures (manual/google.json). Twins are derived.
CANARIES = [
    {"id": "tw-q04", "q": 'site:patents.google.com inurl:"patent" intext:"niobium" AND intext:"superalloy"', "origin": "FACTS.json TW-Q04"},
    {"id": "tw-q38", "q": "site:patents.google.com intitle:superalloy AND intext:niobium AND intext:propulsion", "origin": "FACTS.json TW-Q38"},
    {"id": "tw-q12", "q": 'site:patents.google.com intext:"Description" AND intext:"Government of the United States"', "origin": "FACTS.json TW-Q12"},
    {"id": "tw-q07", "q": 'site:sec.gov "niobium" AND "mining company"', "origin": "FACTS.json TW-Q07"},
    {"id": "r2-serpo-edu", "q": '"Project Serpo" site:.edu', "origin": "manual/google.json"},
    {"id": "r2-serpo-pdf", "q": '"Project Serpo" filetype:pdf', "origin": "manual/google.json"},
    {"id": "r2-schumann-nasa", "q": '"Schumann resonance" site:nasa.gov', "origin": "manual/google.json"},
    {"id": "r2-ahnenerbe-minus", "q": '"Ahnenerbe" Crete -site:reddit.com -site:pinterest.com', "origin": "manual/google.json"},
    {"id": "r2-newgrange-intitle", "q": 'intitle:"Newgrange" acoustics resonance', "origin": "manual/google.json"},
    {"id": "r2-labrys-pdf", "q": "labrys Knossos filetype:pdf", "origin": "manual/google.json"},
]

BLOCK_WORDS = ("captcha", "access denied", "suspended", "too many requests", "429", "403", "anomaly", "challenge")


def twin_of(q: str) -> str:
    return plain_core(parse(q))


def _norm_q(q: str) -> str:
    return " ".join((q or "").split()).casefold()


def _urls(results: list[dict]) -> tuple[list[str], list[str], bool]:
    urls, hosts, url_level = [], [], True
    for r in results:
        u = r.get("url") or ""
        prec = r.get("url_precision") or (r.get("extra") or {}).get("url_precision")
        if u.startswith("label:"):
            hosts.append(u)
            url_level = False
            continue
        if prec in {"host", "alias"}:
            url_level = False
        urls.append(canonicalize_url(u))
        hosts.append(registrable_host(u))
    return urls, hosts, url_level


def is_blocked(rec: dict) -> bool:
    if rec.get("status") == "blocked":
        return True
    if rec.get("http_status") in {403, 429}:
        return True
    reason = (rec.get("reason") or "").lower()
    return rec.get("status") == "error" and any(w in reason for w in BLOCK_WORDS)


def classify_fields(status, http, reason, n, compliance: dict, overlap: dict | None) -> str:
    """Class from stored fields, so `report` can re-derive classes from the log.

    Uses the *worst* verifiable operator: one ignored operator next to an obeyed
    phrase must not average out to 'partial'.
    """
    if is_blocked({"status": status, "http_status": http, "reason": reason}):
        return "BLOCKED"
    if status not in {"ok", None}:
        return "ERROR"
    if not n:
        return "EMPTY"
    vals = [v for v in (compliance or {}).values() if v is not None]
    if not vals:
        return "UNVERIFIABLE"
    cmin = min(vals)
    if cmin >= 0.9:
        return "HONORED"
    if cmin < 0.5:
        if overlap and overlap.get("similar_to_twin"):
            return "IGNORED"
        # Disobeys, but the twin is missing or the list differs from it.
        return "DEGRADED"
    return "PARTIAL"


def classify(op_rec: dict, twin_rec: dict | None, sc: dict | None, overlap: dict | None) -> str:
    comp = {k: v["compliance"] for k, v in (sc or {}).get("operators", {}).items()}
    return classify_fields(op_rec.get("status"), op_rec.get("http_status"), op_rec.get("reason"), len(op_rec.get("results") or []), comp, overlap)


def reclassify(ev: dict) -> str:
    if ev.get("class") == "SKIPPED":
        return "SKIPPED"
    return classify_fields(ev.get("op_status"), ev.get("op_http"), ev.get("op_reason"), ev.get("op_n"), ev.get("compliance") or {}, ev.get("overlap_vs_twin"))


def overlap_metrics(op_results: list[dict], twin_results: list[dict]) -> dict:
    ou, oh, ol = _urls(op_results)
    tu, th, tl = _urls(twin_results)
    level = "url" if (ol and tl) else "host"
    a, b = (ou, tu) if level == "url" else (oh, th)
    j = jaccard(a, b)
    r = rbo_extrapolated(a, b, p=0.9)["rbo"]
    return {"level": level, "jaccard": round(j, 4), "rbo": round(r, 4), "similar_to_twin": j >= 0.5 or r >= 0.5}


def make_event(canary: dict, engine: str, op_rec: dict, twin_rec: dict | None, egress: dict, source: str, ts: str, run_id: str) -> dict:
    parsed = parse(canary["q"])
    rows = op_rec.get("results") or []
    sc = score(parsed, rows) if rows else None
    ov = overlap_metrics(rows, twin_rec.get("results") or []) if (twin_rec and twin_rec.get("results") and rows) else None
    cls = classify(op_rec, twin_rec, sc, ov)
    ev = {
        "ts": ts,
        "run_id": run_id,
        "source": source,
        "engine": engine,
        "egress": egress,
        "canary_id": canary["id"],
        "query": canary["q"],
        "twin": twin_of(canary["q"]),
        "op_status": op_rec.get("status"),
        "op_http": op_rec.get("http_status"),
        "op_reason": (op_rec.get("reason") or "")[:200],
        "op_n": len(rows),
        "twin_status": (twin_rec or {}).get("status"),
        "twin_http": (twin_rec or {}).get("http_status"),
        "twin_n": len((twin_rec or {}).get("results") or []),
        "compliance": {k: v["compliance"] for k, v in (sc or {}).get("operators", {}).items()},
        "verifiable_fraction": {k: v["verifiable_fraction"] for k, v in (sc or {}).get("operators", {}).items()},
        "compliance_mean": (sc or {}).get("compliance_mean"),
        "violation_rate": (sc or {}).get("violation_rate"),
        "overlap_vs_twin": ov,
        "blocked": cls == "BLOCKED" or is_blocked(twin_rec or {}),
        "class": cls,
        "ignored_ops": sorted(k for k, v in (sc or {}).get("operators", {}).items() if v["compliance"] is not None and v["compliance"] < 0.5),
        "op_urls": [r.get("url") for r in rows][:10],
    }
    ev["event_id"] = hashlib.sha256(f"{source}|{engine}|{canary['q']}|{ts}".encode()).hexdigest()[:16]
    return ev


def _load_log() -> list[dict]:
    if not LOG.exists():
        return []
    out = []
    for line in LOG.read_text().splitlines():
        line = line.strip()
        if line:
            out.append(json.loads(line))
    return out


def _append(events: list[dict]) -> int:
    LOG.parent.mkdir(parents=True, exist_ok=True)
    have = {e["event_id"] for e in _load_log()}
    n = 0
    with LOG.open("a") as fh:
        for e in events:
            if e["event_id"] in have:
                continue
            fh.write(json.dumps(e, sort_keys=True) + "\n")
            n += 1
    return n


# ---------------------------------------------------------------- historical ingest

def _runs_from_file(path: Path):
    d = json.loads(path.read_text())
    for key in ("queries",):
        if isinstance(d.get(key), list):
            for q in d[key]:
                if isinstance(q, dict) and "engines" in q:
                    yield q


def historical_events() -> list[dict]:
    from manual_ingest import parse_json_payload

    events = []
    by_q = {_norm_q(c["q"]): c for c in CANARIES}
    extra_canaries = {}
    # 1) manual Google captures (domain-level, box browser, human-paced, 2026-11-22 ~19:05 EST).
    g = DELIV / "manual" / "google.json"
    if g.exists():
        rows = parse_json_payload(json.loads(g.read_text()), "google")
        grouped: dict[str, list] = defaultdict(list)
        for r in rows:
            if r.get("is_ad"):
                continue
            r = dict(r)
            r["url_precision"] = (r.get("extra") or {}).get("url_precision")
            grouped[_norm_q(r["query"])].append(r)
        for nq, rs in grouped.items():
            q = rs[0]["query"]
            if not parse(q).has_operators():
                continue
            can = by_q.get(nq) or extra_canaries.setdefault(nq, {"id": "hist-" + hashlib.sha1(nq.encode()).hexdigest()[:6], "q": q, "origin": "manual/google.json"})
            twin_rows = grouped.get(_norm_q(twin_of(q)))
            op_rec = {"status": "ok", "results": sorted(rs, key=lambda x: x["rank"])}
            twin_rec = {"status": "ok", "results": sorted(twin_rows, key=lambda x: x["rank"])} if twin_rows else None
            events.append(make_event(can, "google_manual", op_rec, twin_rec, {"mode": "direct", "route": "box-browser", "exit_class": "local-direct"}, "historical:manual/google.json", "2026-11-22T19:05:00-0500", "hist-manual-google"))
    # 2) automated fan-out runs that contained operator queries.
    for rel in ("round2/results.json", "tumbleweed/rerun/results.json"):
        p = DELIV / rel
        if not p.exists():
            continue
        qs = list(_runs_from_file(p))
        by_query = {_norm_q(q["query"]): q for q in qs}
        for q in qs:
            if not parse(q["query"]).has_operators():
                continue
            nq = _norm_q(q["query"])
            can = by_q.get(nq) or extra_canaries.setdefault(nq, {"id": "hist-" + hashlib.sha1(nq.encode()).hexdigest()[:6], "q": q["query"], "origin": rel})
            twin_q = by_query.get(_norm_q(twin_of(q["query"])))
            for rec in q["engines"]:
                if rec.get("engine") in {"google", "openalex", "wikipedia"} or rec.get("status") == "skipped":
                    continue  # google = manual merge (ingested above); openalex/wikipedia take no operators
                twin_rec = None
                if twin_q:
                    twin_rec = next((t for t in twin_q["engines"] if t.get("engine") == rec.get("engine")), None)
                eg = q.get("egress") or {}
                events.append(make_event(can, rec["engine"], rec, twin_rec, {k: eg.get(k) for k in ("mode", "route", "exit_class")}, f"historical:{rel}", rec.get("fetched_at") or q.get("fetched_at"), f"hist-{rel}"))
    return events


# ---------------------------------------------------------------- live run

def live_events(engines: list[str], canaries: list[dict], count: int = 10) -> list[dict]:
    import engines as eng
    from session import resolve_egress, resolve_profile

    prof = resolve_profile()
    ua = prof["user_agent"]
    egress = resolve_egress()
    eg_pub = {k: egress.get(k) for k in ("mode", "route", "exit_class", "exit_region")}
    run_id = "live-" + time.strftime("%Y%m%dT%H%M%S")
    events = []
    for can in canaries:
        twin = twin_of(can["q"])
        for name in engines:
            if name.startswith("searxng_"):
                up = name[len("searxng_"):].replace("_", " ")
                op_rec = eng.search_searxng_engine(can["q"], count, egress, ua, prof, up)
                twin_rec = eng.search_searxng_engine(twin, count, egress, ua, prof, up) if not is_blocked(op_rec) else None
            else:
                fn = eng.ADAPTERS.get(name)
                if not fn:
                    continue
                op_rec = fn(can["q"], count, egress, ua, prof)
                if isinstance(op_rec, list):
                    op_rec = op_rec[0]
                if op_rec.get("status") == "skipped":
                    events.append({**make_event(can, name, op_rec, None, eg_pub, "live", op_rec.get("fetched_at"), run_id), "class": "SKIPPED"})
                    continue
                twin_rec = fn(twin, count, egress, ua, prof) if not is_blocked(op_rec) else None
            ev = make_event(can, name, op_rec, twin_rec, eg_pub, "live", op_rec.get("fetched_at") or time.strftime("%Y-%m-%dT%H:%M:%S%z"), run_id)
            events.append(ev)
            print(f"  {can['id']:<22} {name:<20} {ev['class']:<12} comp={ev['compliance_mean']} ov={ (ev['overlap_vs_twin'] or {}).get('jaccard')} n={ev['op_n']}", flush=True)
    return events


# ---------------------------------------------------------------- report

def change_points(events: list[dict]) -> list[dict]:
    events = [dict(e, **{"class": reclassify(e)}) for e in events]
    """Flag when the same (engine, egress route, canary) flips class between consecutive observations."""
    series: dict[tuple, list] = defaultdict(list)
    for e in events:
        if e.get("class") == "SKIPPED":
            continue
        key = (e["engine"], (e.get("egress") or {}).get("route"), e["canary_id"])
        series[key].append(e)
    flips = []
    for key, evs in series.items():
        evs.sort(key=lambda x: x.get("ts") or "")
        for a, b in zip(evs, evs[1:]):
            if a["class"] != b["class"]:
                flips.append({"engine": key[0], "egress_route": key[1], "canary_id": key[2], "from": a["class"], "to": b["class"], "from_ts": a["ts"], "to_ts": b["ts"], "from_compliance": a.get("compliance_mean"), "to_compliance": b.get("compliance_mean"), "block_involved": "BLOCKED" in (a["class"], b["class"])})
    return flips


def summarize(events: list[dict]) -> dict:
    events = [dict(e, **{"class": reclassify(e)}) for e in events]
    per_engine: dict[str, dict] = {}
    for e in events:
        if e.get("class") == "SKIPPED":
            per_engine.setdefault(e["engine"], {"classes": defaultdict(int), "ops": defaultdict(list), "n": 0})["classes"]["SKIPPED"] += 1
            continue
        slot = per_engine.setdefault(e["engine"], {"classes": defaultdict(int), "ops": defaultdict(list), "n": 0})
        slot["n"] += 1
        slot["classes"][e["class"]] += 1
        if e["class"] == "BLOCKED":
            # SearXNG suspends an upstream locally after one block; those repeats are
            # not fresh answers from the engine, so count them apart.
            origin = "searxng_local_suspension" if "suspended" in (e.get("op_reason") or "").lower() else "upstream"
            slot.setdefault("blocks", defaultdict(int))[origin] += 1
        for k, v in (e.get("compliance") or {}).items():
            if v is not None:
                op = k.split(":", 1)[0]
                slot["ops"][op].append(v)
    out = {}
    for engine, s in per_engine.items():
        classes = dict(s["classes"])
        judged = {k: v for k, v in classes.items() if k in {"HONORED", "IGNORED", "PARTIAL", "DEGRADED"}}
        verdict = max(judged, key=judged.get) if judged else ("BLOCKED" if classes.get("BLOCKED") else (max(classes, key=classes.get) if classes else None))
        out[engine] = {
            "observations": s["n"],
            "classes": classes,
            "per_operator_mean_compliance": {op: round(sum(v) / len(v), 4) for op, v in s["ops"].items()},
            "per_operator_observations": {op: len(v) for op, v in s["ops"].items()},
            "majority_class": verdict,
            "blocks_by_origin": dict(s.get("blocks") or {}),
        }
    # Sibling evidence: different operator queries on the same engine returning identical lists.
    siblings = []
    groups = defaultdict(list)
    for e in events:
        if e.get("op_urls"):
            groups[(e["engine"], e["source"], tuple(e["op_urls"]))].append(e["query"])
    for (engine, source, _), qs in groups.items():
        if len(set(qs)) > 1:
            siblings.append({"engine": engine, "source": source, "identical_lists_for": sorted(set(qs))})
    return {"engines": out, "change_points": change_points(events), "identical_sibling_lists": siblings, "n_events": len(events)}


def write_report(events: list[dict]) -> dict:
    s = summarize(events)
    s["generated"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    s["credit"] = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
    s["log"] = str(LOG)
    outdir = LOG.parent
    (outdir / "canary-summary.json").write_text(json.dumps(s, indent=2))
    lines = ["# Canary detector summary", "", f"Generated {s['generated']} from `{LOG.name}` ({s['n_events']} events).", "", "| engine | obs | majority | classes | blocks (upstream / SearXNG suspension) | per-operator compliance (mean) |", "|---|---|---|---|---|---|"]
    for eng_name, v in sorted(s["engines"].items()):
        cls = ", ".join(f"{k} {n}" for k, n in sorted(v["classes"].items()))
        ops = ", ".join(f"{k} {c} (n={v['per_operator_observations'][k]})" for k, c in sorted(v["per_operator_mean_compliance"].items())) or "—"
        b = v.get("blocks_by_origin") or {}
        lines.append(f"| {eng_name} | {v['observations']} | {v['majority_class']} | {cls} | {b.get('upstream', 0)} / {b.get('searxng_local_suspension', 0)} | {ops} |")
    lines += ["", "## Change points", ""]
    if s["change_points"]:
        for c in s["change_points"]:
            lines.append(f"- {c['engine']} / {c['canary_id']} ({c['egress_route']}): {c['from']} → {c['to']} between {c['from_ts']} and {c['to_ts']}{' (block involved)' if c['block_involved'] else ''}")
    else:
        lines.append("- none (each series has one observation or a stable class)")
    lines += ["", "## Identical lists for different operator queries", ""]
    for sb in s["identical_sibling_lists"] or []:
        lines.append(f"- {sb['engine']} ({sb['source']}): " + " | ".join(f"`{q}`" for q in sb["identical_lists_for"]))
    if not s["identical_sibling_lists"]:
        lines.append("- none")
    lines += ["", "Detector limits: it shows operators obeyed or ignored per engine, egress and time, with lists as evidence. It cannot by itself show who or what changed an engine's behaviour, or why.", ""]
    (outdir / "canary-summary.md").write_text("\n".join(lines))
    return s


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Operator-degradation canary detector")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("ingest", help="ingest historical captures (idempotent)")
    r = sub.add_parser("run", help="live paired queries")
    r.add_argument("--engines", nargs="*", default=["searxng_google", "searxng_bing", "searxng_brave", "searxng_duckduckgo", "searxng_qwant", "google_cse", "brave"])
    r.add_argument("--canaries", nargs="*", help="canary ids (default all)")
    r.add_argument("--count", type=int, default=10)
    sub.add_parser("report", help="summary + change points")
    a = ap.parse_args(argv)
    if a.cmd == "ingest":
        evs = historical_events()
        print(f"historical events: {len(evs)}; appended {_append(evs)} new to {LOG}")
    elif a.cmd == "run":
        cans = [c for c in CANARIES if not a.canaries or c["id"] in a.canaries]
        evs = live_events(a.engines, cans, a.count)
        print(f"live events: {len(evs)}; appended {_append(evs)} to {LOG}")
        write_report(_load_log())
    else:
        s = write_report(_load_log())
        print(json.dumps({k: {"majority": v["majority_class"], "classes": v["classes"], "ops": v["per_operator_mean_compliance"]} for k, v in s["engines"].items()}, indent=2))
        print(f"change points: {len(s['change_points'])}; identical sibling lists: {len(s['identical_sibling_lists'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
