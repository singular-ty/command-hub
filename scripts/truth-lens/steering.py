"""Measure extra steering across pre-declared egress/profile cells.

This compares cells. It does not change a cell after a block in order to get through.
"""

from __future__ import annotations

from collections import Counter
from urllib.parse import urlparse

from metrics import canonicalize_url, pairwise_metrics, registrable_host


CHALLENGE_STATUSES = {"blocked"}
RATE_LIMIT_HINTS = ("429", "qpm", "rate limit", "too many requests")


def cell_summary(query_payload: dict) -> dict:
    """Summarize one fan-out (one egress × profile × query)."""
    engines = []
    challenges = 0
    rate_limits = 0
    result_total = 0
    ok = 0
    cc = Counter()
    for rec in query_payload.get("engines") or []:
        status = rec.get("status") or "unknown"
        n = len(rec.get("results") or [])
        reason = (rec.get("reason") or "").lower()
        http = rec.get("http_status")
        challenged = status in CHALLENGE_STATUSES or http in {202, 403, 401}
        limited = http == 429 or any(h in reason for h in RATE_LIMIT_HINTS)
        if challenged:
            challenges += 1
        if limited:
            rate_limits += 1
        if status == "ok":
            ok += 1
            result_total += n
            for r in rec.get("results") or []:
                host = (urlparse(r.get("url") or "").hostname or "").lower()
                tld = host.split(".")[-1] if host else ""
                if tld:
                    cc[tld] += 1
        engines.append(
            {
                "engine": rec.get("engine"),
                "status": status,
                "http_status": http,
                "n_results": n,
                "challenged": challenged,
                "rate_limited": limited,
            }
        )
    return {
        "query": query_payload.get("query"),
        "egress": query_payload.get("egress"),
        "profile": query_payload.get("profile"),
        "n_engines": len(engines),
        "n_ok": ok,
        "result_total": result_total,
        "challenge_count": challenges,
        "rate_limit_count": rate_limits,
        "cctld_counts": dict(cc),
        "engines": engines,
    }


def _lists_by_engine(query_payload: dict) -> dict[str, list[str]]:
    out = {}
    for rec in query_payload.get("engines") or []:
        if rec.get("status") != "ok":
            continue
        urls = [canonicalize_url(r.get("url") or "") for r in (rec.get("results") or [])]
        urls = [u for u in urls if u]
        if urls:
            out[rec["engine"]] = urls
    return out


def compare_cells(cell_a: dict, cell_b: dict, label_a: str, label_b: str) -> dict:
    """Compare two pre-declared cells of the *same* query. No identity switching."""
    sa, sb = cell_summary(cell_a), cell_summary(cell_b)
    lists_a, lists_b = _lists_by_engine(cell_a), _lists_by_engine(cell_b)
    shared = sorted(set(lists_a) & set(lists_b))
    per_engine = []
    for eng in shared:
        metrics = pairwise_metrics({label_a: lists_a[eng], label_b: lists_b[eng]})
        pair = metrics["pairs"][0] if metrics["pairs"] else {}
        per_engine.append({"engine": eng, **{k: pair[k] for k in pair if k != "engines"}})
    tlds = sorted(set(sa["cctld_counts"]) | set(sb["cctld_counts"]))
    skew = {
        tld: {
            label_a: sa["cctld_counts"].get(tld, 0),
            label_b: sb["cctld_counts"].get(tld, 0),
        }
        for tld in tlds
    }
    return {
        "query": sa.get("query") or sb.get("query"),
        "cells": [label_a, label_b],
        "challenge_count": {label_a: sa["challenge_count"], label_b: sb["challenge_count"]},
        "rate_limit_count": {label_a: sa["rate_limit_count"], label_b: sb["rate_limit_count"]},
        "result_total": {label_a: sa["result_total"], label_b: sb["result_total"]},
        "n_ok": {label_a: sa["n_ok"], label_b: sb["n_ok"]},
        "result_total_delta": sb["result_total"] - sa["result_total"],
        "challenge_delta": sb["challenge_count"] - sa["challenge_count"],
        "cctld_skew": skew,
        "per_engine_overlap": per_engine,
        "note": (
            "Differences may reflect engine steering of the egress/profile, "
            "or ordinary A/B noise. A higher challenge rate on Tor/VPN/research-UA "
            "is a finding, not a reason to disguise the next request."
        ),
    }
