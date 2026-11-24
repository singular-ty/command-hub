#!/usr/bin/env python3
"""hunt — run the S3v3n search loop (Method §32) on a target.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

    python3 hunt.py "US10144532B2 inertial mass reduction craft" [--iterations 2] [--deeper] [--full-scan] [--absence] [--out DIR]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import disconfirm  # noqa: E402
import opsearch  # noqa: E402
import opsources  # noqa: E402
import pivots  # noqa: E402
from loop import Hunt  # noqa: E402
from session import resolve_egress, resolve_profile  # noqa: E402


def _shares_person(a: list, b: list) -> bool:
    """Same first + last name counts (e.g. 'Salvatore Pais' vs 'Salvatore Cezar Pais'): keep possible aliases out of the baseline."""
    key = lambda n: (n.lower().split()[0], n.lower().split()[-1]) if n.split() else None  # noqa: E731
    return bool({key(x) for x in a} & {key(y) for y in b})


def run_patent_hunt(target: str, out: Path, *, iterations: int = 2, full_scan: bool = False, absence: bool = False, deeper: bool = False,
                    patent_budget: int = 8, query_budget: int = 14):
    """Live §32 loop on a patent target (shared by hunt.py and axios.py). Returns (Hunt, result)."""
    egress = resolve_egress()
    ua = resolve_profile()["user_agent"]

    def search_fn(q, sources):
        return opsearch.run(q, sources, count=10, fetch_top=0, live_fetch=False)

    h = Hunt(
        target, out, egress=egress, search_fn=search_fn,
        patent_fn=lambda pub: pivots.fetch_google_patent(pub, egress),
        cache_fn=lambda url: opsources.cache_lookup(url.replace("https://", ""), None, ua, egress),
        money_fns={"usaspending": lambda kw: pivots.usaspending(kw, egress), "sbir": lambda k: pivots.sbir(k, egress),
                   "sec_edgar_fts": lambda q: pivots.sec_edgar_fts(q, egress)},
        patent_budget=patent_budget, query_budget=query_budget,
    )
    res = h.run(iterations, full_scan=full_scan, absence=absence, deeper=deeper)
    post_checks(h, target)
    h.save(absence=absence)
    return h, res


def post_checks(h, target: str) -> None:
    """§29 checks on what was fetched: same-name check per inventor; overlap rarity of the target's features."""
    h.same_name = {}
    for inv in {i for r in h.records.values() for i in r.get("inventors") or []}:
        recs = [{"source": p, "affiliation": (r.get("assignee_original") or ["UNKNOWN"])[0]} for p, r in h.records.items() if inv in (r.get("inventors") or [])]
        h.same_name[inv] = disconfirm.same_name_check(inv, recs)
    tgt = [p for p in pivots.extract_patent_numbers(target) if p in h.records]
    if tgt:
        t = h.records[tgt[0]]
        tf = {f"cpc:{c}" for c in t.get("cpc") or []} | {f"assignee:{x.lower()}" for x in t.get("assignee_original") or []}
        feat = {f for f in tf if f.startswith("cpc:") and f.endswith(max((c for c in t.get('cpc') or ['']), key=len))} | {f for f in tf if f.startswith("assignee:")}
        base = [{f"cpc:{c}" for c in r.get("cpc") or []} | {f"assignee:{x.lower()}" for x in r.get("assignee_original") or []}
                for p, r in h.records.items() if p != tgt[0] and not _shares_person(r.get("inventors") or [], t.get("inventors") or [])]
        if feat:
            h.coincidence = disconfirm.overlap_rarity(feat, tf, base)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="S3v3n Method search loop")
    ap.add_argument("target")
    ap.add_argument("--iterations", type=int, default=2)
    ap.add_argument("--deeper", action="store_true", help="report graph growth vs the previous run in --out; says NOT DEEPER if nothing new")
    ap.add_argument("--full-scan", action="store_true", help="cluster findings HIGH SIGNAL/RELATED/POSSIBLE/NOISE/FALSE POSITIVES")
    ap.add_argument("--absence", action="store_true", help="'what isn't there' mode: lead with NEGATIVE SPACE FINDINGS")
    ap.add_argument("--out", default=None)
    ap.add_argument("--patent-budget", type=int, default=8)
    ap.add_argument("--query-budget", type=int, default=14)
    ap.add_argument("--claims", type=Path, default=None, help="topic mode: JSON spec of claims/expectations for a non-patent target (see topic.py)")
    ap.add_argument("--fetch-top", type=int, default=3, help="topic mode: results fetched per query")
    a = ap.parse_args(argv)
    if a.claims or not pivots.extract_patent_numbers(a.target):
        if not a.claims:
            print("no patent number in target and no --claims spec: the patent loop would return an empty graph. "
                  "Pass --claims SPEC.json for topic mode (topic.py).", file=sys.stderr)
            return 2
        import topic
        slug = re.sub(r"[^A-Za-z0-9]+", "_", a.target)[:40]
        out = Path(a.out or f"/workspace/deliverables/truth-lens/hunt/{slug}")
        spec = json.loads(a.claims.read_text())
        spec.setdefault("target", a.target)
        egress, ua = resolve_egress(), resolve_profile()["user_agent"]
        th = topic.TopicHunt(spec, out, search_fn=lambda q: opsearch.run(q, ["searxng", "wikipedia", "openalex"], count=10, fetch_top=0, live_fetch=False),
                             fetch_fn=topic.make_fetch(ua, egress), fetch_top=a.fetch_top, query_budget=max(a.query_budget, 30))
        r = th.run()
        print(f"\nreport: {out/'report.md'}  queries={r['queries_used']} fetches={r['fetches']} ok={r['fetch_ok']} blocks={len(r['blocks'])}")
        return 0
    slug = re.sub(r"[^A-Za-z0-9]+", "_", a.target.split()[0])[:40]
    out = Path(a.out or f"/workspace/deliverables/truth-lens/hunt/{slug}")
    h, res = run_patent_hunt(a.target, out, iterations=a.iterations, full_scan=a.full_scan, absence=a.absence, deeper=a.deeper,
                             patent_budget=a.patent_budget, query_budget=a.query_budget)
    print(f"\nreport: {out/'report.md'}")
    for it in res["iterations"]:
        print(f"iteration {it['iteration']}: {it['growth']} {'DEEPER' if it['deeper'] else 'NOT DEEPER'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
