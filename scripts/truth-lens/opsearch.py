#!/usr/bin/env python3
"""opsearch — an operator search engine that enforces operators itself.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

    python3 opsearch.py 'site:patents.google.com intext:niobium superalloy' [--sources ...] [--json]
    python3 opsearch.py 'cache:example.com/page'            # nearest Wayback snapshot

1. Parse the Google-style query (operator_parser).
2. Fan the query out; push operators to sources that support them natively.
3. Merge + dedupe by canonical URL, rank with reciprocal rank fusion (k=60).
4. ALWAYS re-apply every operator locally (verifier). Unknown text checks are
   resolved by fetching page text: archive copy first (Wayback id_ / Common
   Crawl WARC range), then the live page only if robots.txt allows, with an
   honest UA and a per-host gap. A block is logged, never evaded.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from typing import Optional

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from metrics import canonicalize_url  # noqa: E402
from operator_parser import parse  # noqa: E402
from session import EgressBlockedError, resolve_egress, resolve_profile  # noqa: E402
from verifier import FAIL, PASS, UNKNOWN, check_result, score  # noqa: E402

TEXT_OPS = {"intext", "phrase", "around", "intitle", "term"}
RRF_K = 60


def rrf(ranked_lists: dict[str, list[str]], k: int = RRF_K) -> dict[str, float]:
    """Reciprocal rank fusion (Cormack, Clarke & Büttcher 2009): sum 1/(k+rank)."""
    scores: dict[str, float] = {}
    for _, lst in ranked_lists.items():
        seen = set()
        for rank, item in enumerate(lst, start=1):
            if item in seen:
                continue
            seen.add(item)
            scores[item] = scores.get(item, 0.0) + 1.0 / (k + rank)
    return scores


def _flatten(got) -> list[tuple[dict, list[str]]]:
    if isinstance(got, list):
        return got
    return [got]


def _needs_text(parsed, states: dict) -> bool:
    for g in parsed.operator_groups():
        from verifier import group_key

        if states.get(group_key(g)) == UNKNOWN and any(c.op in TEXT_OPS for c in g):
            return True
    return False


def run(query: str, sources: Optional[list[str]] = None, count: int = 10, fetch_top: int = 8, strict: bool = False, live_fetch: bool = True) -> dict:
    import opsources

    parsed = parse(query)
    prof = resolve_profile()
    ua = prof["user_agent"]
    started = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    try:
        egress = resolve_egress()
    except EgressBlockedError as exc:
        return {"query": query, "error": f"egress: {exc}", "started_at": started}
    eg_pub = {k: egress.get(k) for k in ("mode", "route", "exit_class", "exit_region")}

    if parsed.cache:
        before = parsed.single("before")
        ts = None
        if before:
            ts = before[0].replace("-", "")
        out = opsources.cache_lookup(parsed.cache, ts, ua, egress)
        return {"tool": "opsearch", "mode": "cache", "query": query, "parsed": parsed.to_dict(), "egress": eg_pub, "user_agent": ua, "cache": out}

    wanted = sources or opsources.DEFAULT_SOURCES
    source_reports = []
    lists: dict[str, list[str]] = {}
    merged: dict[str, dict] = {}
    native_by_source: dict[str, list[str]] = {}
    for name in wanted:
        fn = opsources.SOURCES.get(name)
        if not fn:
            source_reports.append({"source": name, "status": "skipped", "reason": "unknown source"})
            continue
        for rec, native in _flatten(fn(parsed, count, egress, ua, prof)):
            sname = rec.get("engine") or name
            native_by_source[sname] = native
            rows = rec.get("results") or []
            report = {
                "source": sname,
                "status": rec.get("status"),
                "reason": rec.get("reason"),
                "http_status": rec.get("http_status"),
                "latency_ms": rec.get("latency_ms"),
                "fetched_at": rec.get("fetched_at"),
                "n_results": len(rows),
                "native_operators": native,
            }
            for extra_key in ("cdx_rows", "collection", "native_params", "upstream"):
                if rec.get(extra_key) is not None:
                    report[extra_key] = rec[extra_key]
            if rows:
                sc = score(parsed, rows)
                report["source_compliance"] = {k: v["compliance"] for k, v in sc["operators"].items()}
                report["source_compliance_mean"] = sc["compliance_mean"]
            source_reports.append(report)
            ranked = []
            for r in rows:
                cu = canonicalize_url(r.get("url") or "")
                if not cu:
                    continue
                ranked.append(cu)
                m = merged.setdefault(cu, {"url": r.get("url"), "title": "", "snippet": "", "extra": {}, "found_by": []})
                m["found_by"].append({"source": sname, "rank": r.get("rank")})
                if len(r.get("title") or "") > len(m["title"]):
                    m["title"] = r["title"]
                if len(r.get("snippet") or "") > len(m["snippet"]):
                    m["snippet"] = r["snippet"]
                for k, v in (r.get("extra") or {}).items():
                    m["extra"].setdefault(k, v)
            if ranked:
                lists[sname] = ranked

    fused = rrf(lists)
    order = sorted(merged, key=lambda u: -fused.get(u, 0.0))
    snapshot_log = []
    if parsed.single("before"):
        looked = 0
        for cu in order:
            if looked >= fetch_top:
                break
            item = merged[cu]
            if item["extra"].get("date") or FAIL in check_result(parsed, item).values():
                continue
            looked += 1
            first = opsources.earliest_snapshot(item["url"], ua, egress)
            snapshot_log.append({"url": item["url"], "earliest_wayback": first})
            if first:
                item["extra"]["existed_by"] = first
    bodies: dict[str, str] = {}
    fetch_log = []
    fetched = 0
    for cu in order:
        if fetched >= fetch_top:
            break
        item = merged[cu]
        states = check_result(parsed, item)
        if FAIL in states.values() or not _needs_text(parsed, states):
            continue
        text, how = None, ""
        ex = item["extra"]
        if ex.get("snapshot_ts"):
            text = opsources.wayback_text(ex["snapshot_ts"], item["url"], ua, egress)
            how = "wayback-id_"
        elif ex.get("warc"):
            text = opsources.fetch_commoncrawl_text(ex["warc"], ua, egress)
            how = "commoncrawl-warc"
        why = "ok" if text else "archive copy unavailable"
        if text is None and live_fetch:
            text, why = opsources.fetch_live_text(item["url"], ua, egress)
            how = "live (robots.txt checked)"
        fetched += 1
        fetch_log.append({"url": item["url"], "via": how, "result": "ok" if text else why, "chars": len(text or "")})
        if text:
            bodies[item["url"]] = text
            if not item["title"]:
                item["title"] = text.split("\n", 1)[0][:200]

    out_rows, rejected = [], []
    for cu in order:
        item = merged[cu]
        states = check_result(parsed, item, bodies.get(item["url"]))
        verdict = "rejected" if FAIL in states.values() else ("verified" if all(s == PASS for s in states.values()) else "unverified")
        enforcement = {
            k: {
                "asked_natively_at": sorted(s for s, nat in native_by_source.items() if k in nat and any(f["source"] == s for f in item["found_by"])),
                "local_state": v,
            }
            for k, v in states.items()
        }
        row = {
            "url": item["url"],
            "title": item["title"],
            "snippet": item["snippet"][:300],
            "rrf": round(fused.get(cu, 0.0), 6),
            "found_by": item["found_by"],
            "operator_states": states,
            "enforcement": enforcement,
            "verdict": verdict,
            "text_checked": item["url"] in bodies,
            "date": item["extra"].get("date"),
        }
        if verdict == "rejected" or (strict and verdict != "verified"):
            rejected.append(row)
        else:
            out_rows.append(row)
    for i, r in enumerate(out_rows, start=1):
        r["rank"] = i
    return {
        "tool": "opsearch",
        "credit": "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.",
        "query": query,
        "parsed": parsed.to_dict(),
        "started_at": started,
        "finished_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "egress": eg_pub,
        "user_agent": ua,
        "strict": strict,
        "sources": source_reports,
        "fetches": fetch_log,
        "before_proofs": snapshot_log,
        "results": out_rows,
        "rejected": rejected,
        "counts": {
            "merged_unique": len(merged),
            "kept": len(out_rows),
            "verified": sum(1 for r in out_rows if r["verdict"] == "verified"),
            "unverified": sum(1 for r in out_rows if r["verdict"] == "unverified"),
            "rejected": len(rejected),
        },
    }


def format_text(res: dict) -> str:
    if res.get("error"):
        return f"error: {res['error']}"
    if res.get("mode") == "cache":
        c = res["cache"]
        lines = [f"cache: {c['target']}  (Wayback; Google's cache is retired)"]
        cl = c.get("closest")
        lines.append(f"  closest: {cl.get('url')} [{cl.get('timestamp')}] status={cl.get('status')}" if cl else "  closest: none")
        for n in c.get("neighbours") or []:
            lines.append(f"  - {n['timestamp']} {n.get('statuscode')} {n['replay']}")
        return "\n".join(lines)
    lines = [f"opsearch: {res['query']}", f"  core: {res['parsed']['core']!r}  operators: {res['parsed']['operator_keys']}"]
    for w in res["parsed"]["warnings"]:
        lines.append(f"  ! {w}")
    lines.append("  sources:")
    for s in res["sources"]:
        comp = s.get("source_compliance_mean")
        lines.append(f"    {s['source']:<22} {s['status']:<8} n={s['n_results']:<3} native={len(s['native_operators'])} compliance={comp}  {'' if s['status']=='ok' else (s.get('reason') or '')[:90]}")
    c = res["counts"]
    lines.append(f"  merged={c['merged_unique']} kept={c['kept']} (verified={c['verified']}, unverified={c['unverified']}) rejected={c['rejected']}")
    for r in res["results"][:20]:
        src = ",".join(f"{f['source']}#{f['rank']}" for f in r["found_by"])
        lines.append(f"  {r['rank']:>2}. [{r['verdict']}] {r['url']}")
        if r["title"]:
            lines.append(f"      {r['title'][:110]}")
        lines.append(f"      via {src}  rrf={r['rrf']}")
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Operator search engine with local operator enforcement.")
    ap.add_argument("query")
    ap.add_argument("--sources", nargs="*", help="google_cse searxng brave marginalia wikipedia openalex commoncrawl wayback")
    ap.add_argument("--count", type=int, default=10)
    ap.add_argument("--fetch-top", type=int, default=8, help="max pages to fetch for intext:/phrase checks (archive copy first)")
    ap.add_argument("--no-live-fetch", action="store_true", help="never fetch origin pages; archive copies only")
    ap.add_argument("--strict", action="store_true", help="keep only results where every operator is verified")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--out", help="also write JSON here")
    a = ap.parse_args(argv)
    res = run(a.query, a.sources, a.count, a.fetch_top, a.strict, not a.no_live_fetch)
    if a.out:
        with open(a.out, "w") as fh:
            json.dump(res, fh, indent=2)
    print(json.dumps(res, indent=2) if a.json else format_text(res))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
