"""Canary baselines and longitudinal drift flags. A first run can only write a baseline."""

from __future__ import annotations

import json
from pathlib import Path

from metrics import canonicalize_url, pairwise_metrics

DEFAULT_CANARIES = [
    "Minoan labrys meaning",
    "Schumann resonance frequency",
    "Project Serpo",
]

RBO_FLAG = 0.15  # flag if extrapolated RBO falls by this much (or from 1 toward 0)
JACCARD_FLAG = 0.2


def lists_from_query_payload(payload: dict) -> dict[str, list[str]]:
    out = {}
    for rec in payload.get("engines") or []:
        if rec.get("status") != "ok":
            continue
        urls = [canonicalize_url(r.get("url") or "") for r in (rec.get("results") or [])]
        urls = [u for u in urls if u]
        if urls:
            out[rec["engine"]] = urls
    return out


def snapshot(run: dict) -> dict:
    cells = []
    for q in run.get("queries") or []:
        cells.append(
            {
                "query": q.get("query"),
                "fetched_at": q.get("fetched_at"),
                "egress": q.get("egress"),
                "profile": (q.get("profile") or {}).get("id") or (run.get("profile") or {}).get("id"),
                "lists": lists_from_query_payload(q),
                "statuses": {e.get("engine"): e.get("status") for e in (q.get("engines") or [])},
            }
        )
    return {
        "tool": "truth-lens-baseline",
        "started_at": run.get("started_at"),
        "finished_at": run.get("finished_at"),
        "egress": run.get("egress"),
        "profile": run.get("profile"),
        "cells": cells,
    }


def save_baseline(path: Path, run: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(snapshot(run), indent=2, ensure_ascii=False) + "\n")


def compare_to_baseline(run: dict, baseline: dict, rbo_drop: float = RBO_FLAG, jac_drop: float = JACCARD_FLAG) -> dict:
    prev = {c["query"]: c for c in baseline.get("cells") or [] if c.get("query")}
    flags = []
    comparisons = []
    for q in run.get("queries") or []:
        query = q.get("query")
        old = prev.get(query)
        if not old:
            continue
        new_lists = lists_from_query_payload(q)
        old_lists = old.get("lists") or {}
        new_status = {e.get("engine"): e.get("status") for e in (q.get("engines") or [])}
        old_status = old.get("statuses") or {}
        for eng in sorted(set(old_lists) | set(new_lists) | set(old_status) | set(new_status)):
            item = {"query": query, "engine": eng, "before_status": old_status.get(eng), "after_status": new_status.get(eng)}
            if old_status.get(eng) == "ok" and new_status.get(eng) in {"blocked", "error"}:
                item["flag"] = "new-challenge-or-error"
                flags.append(item)
            if eng in old_lists and eng in new_lists:
                pair = pairwise_metrics({"before": old_lists[eng], "after": new_lists[eng]})["pairs"][0]
                item["jaccard_all"] = pair["jaccard_all"]
                item["rbo"] = pair["rbo"]["rbo"]
                if (1.0 - pair["rbo"]["rbo"]) >= rbo_drop or (1.0 - pair["jaccard_all"]) >= jac_drop:
                    item["flag"] = "rank-drift"
                    flags.append(item)
            comparisons.append(item)
    return {
        "baseline_started_at": baseline.get("started_at"),
        "current_started_at": run.get("started_at"),
        "comparisons": comparisons,
        "flags": flags,
        "note": (
            "Drift can be ordinary A/B noise, corpus change, or the engine treating this client differently. "
            "A flag is not a reason to change UA or egress to recover the old list."
        ),
    }


def load_baseline(path: Path) -> dict:
    return json.loads(path.read_text())
