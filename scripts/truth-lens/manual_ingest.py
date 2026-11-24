"""Ingest operator-captured SERP lists (JSON/CSV) from a real browser.

This is the legal path for a Google (or other) web ranking snapshot when no
official API key is available. Files are not invented. Challenge pages and
captcha-solved lists are not accepted as a feature — the operator must capture
what they actually saw.
"""

from __future__ import annotations

import csv
import json
import re
from pathlib import Path
from typing import Iterable

IGNORE_PREFIXES = ("example", "readme")

REQUIRED = ("query", "engine", "rank", "url", "title")


def _norm_query(q: str) -> str:
    return " ".join((q or "").split()).casefold()


def _truthy(v) -> bool:
    if isinstance(v, bool):
        return v
    if v is None:
        return False
    return str(v).strip().lower() in {"1", "true", "yes", "y", "ad"}


# Display-domain aliases seen in operator browser captures (not invented ranks).
DOMAIN_ALIASES = {
    "youtube(video)": "youtube.com",
    "youtube": "youtube.com",
    "youtu.be": "youtube.com",
}
# Tokens that are UI labels, not DNS names.
DOMAIN_LABELS = {"forum", "social"}


def normalize_domain(domain: str) -> tuple[str, str]:
    """Return (url_or_empty, precision) where precision is host | alias | label | empty."""
    d = (domain or "").strip()
    if not d:
        return "", "empty"
    key = d.casefold()
    if key in DOMAIN_LABELS:
        return f"label:{key}", "label"
    if key in DOMAIN_ALIASES:
        host = DOMAIN_ALIASES[key]
        return f"https://{host}/", "alias"
    # squarespace.com(paper) → squarespace.com
    if "(" in d and d.endswith(")"):
        d = d.split("(", 1)[0].strip()
        if d:
            return f"https://{d.lstrip('.').lstrip('/')}/", "alias"
    if "." in d and " " not in d:
        return f"https://{d.lstrip('.').lstrip('/')}/", "host"
    return f"label:{d}", "label"


def _row(query: str, engine: str, rank, url: str, title: str, snippet: str = "", is_ad=False, extra: dict | None = None) -> dict:
    extra = dict(extra or {})
    url = (url or extra.get("link") or "").strip()
    domain = (extra.get("domain") or "").strip()
    precision = extra.get("url_precision")
    if not url and domain:
        url, precision = normalize_domain(domain)
        extra["domain"] = domain
        extra["url_precision"] = precision
    try:
        rnk = int(rank)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"rank must be an integer, got {rank!r}") from exc
    if rnk < 1:
        raise ValueError(f"rank must be >= 1, got {rnk}")
    if not url:
        raise ValueError("url or domain is required")
    item = {
        "query": (query or "").strip(),
        "engine": (engine or "").strip().lower(),
        "rank": rnk,
        "url": url,
        "title": (title or "").strip(),
        "snippet": (snippet or "").strip(),
        "is_ad": _truthy(is_ad),
        "source": "manual-capture",
    }
    if extra:
        item["extra"] = extra
    if not item["query"] or not item["engine"]:
        raise ValueError("query and engine are required")
    return item


def _from_results_list(query: str, engine: str, results: list, defaults: dict | None = None) -> list[dict]:
    rows = []
    for item in results or []:
        if not isinstance(item, dict):
            raise ValueError("each result must be an object")
        q = item.get("query") or query
        eng = (item.get("engine") or engine or "").strip().lower()
        extra = {
            "captured_at": (defaults or {}).get("captured_at") or item.get("captured_at"),
            "domain": item.get("domain") or "",
        }
        rows.append(
            _row(
                q,
                eng,
                item.get("rank"),
                item.get("url") or item.get("link") or "",
                item.get("title") or "",
                item.get("snippet") or item.get("content") or "",
                item.get("is_ad", False),
                extra=extra,
            )
        )
    return rows


def parse_json_payload(data, default_engine: str = "") -> list[dict]:
    """Accept shape A (file object with queries[]), shape B (flat list), or a single query object."""
    if isinstance(data, list):
        # Flat rows, or a list of query objects
        rows = []
        for item in data:
            if not isinstance(item, dict):
                raise ValueError("JSON list entries must be objects")
            if "results" in item and "rank" not in item:
                q = item.get("query") or ""
                eng = item.get("engine") or default_engine
                rows.extend(_from_results_list(q, eng, item.get("results") or [], item))
            else:
                rows.append(
                    _row(
                        item.get("query") or "",
                        item.get("engine") or default_engine,
                        item.get("rank"),
                        item.get("url") or item.get("link") or "",
                        item.get("title") or "",
                        item.get("snippet") or item.get("content") or "",
                        item.get("is_ad", False),
                    )
                )
        return rows
    if not isinstance(data, dict):
        raise ValueError("JSON must be an object or a list")
    engine = data.get("engine") or default_engine
    defaults = {"captured_at": data.get("captured_at"), "captured_how": data.get("captured_how")}
    rows: list[dict] = []
    if "queries" in data:
        for qobj in data.get("queries") or []:
            if not isinstance(qobj, dict):
                raise ValueError("queries entries must be objects")
            q = qobj.get("query") or ""
            eng = qobj.get("engine") or engine
            rows.extend(_rows_from_query_object(q, eng, qobj, defaults))
        return rows
    if "results" in data:
        results = data.get("results") or []
        # Shape C: list of per-query groups with organic/ads (browser-capture export).
        if results and isinstance(results[0], dict) and ("organic" in results[0] or ("query" in results[0] and "rank" not in results[0])):
            rows = []
            for qobj in results:
                if not isinstance(qobj, dict):
                    raise ValueError("results groups must be objects")
                q = qobj.get("query") or data.get("query") or ""
                eng = qobj.get("engine") or engine or "google"
                rows.extend(_rows_from_query_object(q, eng, qobj, {**defaults, **qobj}))
            return rows
        return _from_results_list(data.get("query") or "", engine, results, defaults)
    raise ValueError("JSON object needs a 'queries' or 'results' list (shape A), or use a flat list (shape B)")


def _rows_from_query_object(query: str, engine: str, qobj: dict, defaults: dict | None = None) -> list[dict]:
    rows = []
    organic = qobj.get("organic") or qobj.get("results") or []
    if organic:
        rows.extend(_from_results_list(query, engine, organic, defaults))
    ads = qobj.get("ads") or []
    if ads:
        max_rank = max((int(r["rank"]) for r in rows), default=0)
        normalized = []
        for i, item in enumerate(ads, start=1):
            if not isinstance(item, dict):
                continue
            item = dict(item)
            item["is_ad"] = True
            if item.get("rank") is None:
                item["rank"] = max_rank + i
            normalized.append(item)
        rows.extend(_from_results_list(query, engine, normalized, defaults))
    return rows


def parse_csv(text: str, default_engine: str = "") -> list[dict]:
    reader = csv.DictReader(text.splitlines())
    if not reader.fieldnames:
        raise ValueError("CSV needs a header row")
    fieldmap = {re.sub(r"[^a-z0-9]+", "", (n or "").strip().casefold()): n for n in reader.fieldnames}

    def col(*names: str) -> str | None:
        for n in names:
            key = re.sub(r"[^a-z0-9]+", "", n)
            if key in fieldmap:
                return fieldmap[key]
        return None

    qcol, ecol, rcol, ucol, tcol = col("query"), col("engine"), col("rank"), col("url", "link"), col("title")
    scol, acol = col("snippet", "content"), col("is_ad", "ad", "isad")
    missing = [n for n, c in [("query", qcol), ("engine", ecol if default_engine else ecol), ("rank", rcol), ("url", ucol), ("title", tcol)] if not c and n != "engine"]
    if not ecol and not default_engine:
        missing.append("engine")
    if missing:
        raise ValueError(f"CSV missing required columns: {', '.join(missing)}")
    rows = []
    for rec in reader:
        rows.append(
            _row(
                rec.get(qcol) or "",
                (rec.get(ecol) if ecol else "") or default_engine,
                rec.get(rcol),
                rec.get(ucol) or "",
                rec.get(tcol) or "",
                rec.get(scol) if scol else "",
                rec.get(acol) if acol else False,
            )
        )
    return rows


def is_ignored_name(path: Path) -> bool:
    stem = path.stem.casefold()
    return any(stem == p or stem.startswith(p) for p in IGNORE_PREFIXES)


def load_manual_dir(path: Path, default_engine: str = "") -> list[dict]:
    """Load every *.json / *.csv except README and example* files."""
    root = Path(path)
    if not root.exists():
        raise FileNotFoundError(str(root))
    if root.is_file():
        files = [root]
    else:
        files = sorted([p for p in root.iterdir() if p.is_file() and p.suffix.lower() in {".json", ".csv"} and not is_ignored_name(p)])
    rows: list[dict] = []
    for fp in files:
        text = fp.read_text(encoding="utf-8")
        hint = default_engine or (fp.stem if fp.stem.casefold() not in {"manual", "captures"} else "")
        if fp.suffix.lower() == ".json":
            data = json.loads(text)
            part = parse_json_payload(data, default_engine=hint)
        else:
            part = parse_csv(text, default_engine=hint)
        for r in part:
            r.setdefault("extra", {})
            if isinstance(r.get("extra"), dict):
                r["extra"]["manual_file"] = fp.name
        rows.extend(part)
    return rows


def group_by_query_engine(rows: Iterable[dict]) -> dict[str, dict[str, list[dict]]]:
    """query_norm -> engine -> organic-first result list (ads kept, sorted by rank)."""
    grouped: dict[str, dict[str, list[dict]]] = {}
    for r in rows:
        qn = _norm_query(r["query"])
        eng = r["engine"]
        grouped.setdefault(qn, {}).setdefault(eng, []).append(r)
    for qn, engines in grouped.items():
        for eng, items in engines.items():
            items.sort(key=lambda x: (int(x["rank"]), x.get("url") or ""))
    return grouped


def records_for_query(query: str, grouped: dict, fetched_at: str = "") -> list[dict]:
    """Build engine records (status=ok, source=manual-capture) for one query."""
    qn = _norm_query(query)
    engines = grouped.get(qn) or {}
    out = []
    for eng, items in engines.items():
        results = []
        ads = 0
        for it in items:
            if it.get("is_ad"):
                ads += 1
            results.append(
                {
                    "rank": it["rank"],
                    "url": it["url"],
                    "title": it.get("title") or "",
                    "snippet": it.get("snippet") or "",
                    "is_ad": bool(it.get("is_ad")),
                    "extra": {"source": "manual-capture", **(it.get("extra") or {})},
                }
            )
        out.append(
            {
                "engine": eng,
                "kind": "web_index",
                "status": "ok",
                "reason": f"manual-capture ({len(results)} row(s) ingested from an operator browser snapshot)",
                "http_status": None,
                "latency_ms": None,
                "results": results,
                "ads_count": ads,
                "fetched_at": fetched_at or None,
                "endpoint": None,
                "session": {"cookies_sent": "unknown", "cookie_jar": "operator-browser", "source": "manual-capture"},
                "source": "manual-capture",
            }
        )
    return out


def merge_into_run(run: dict, rows: list[dict], replace_same_engine: bool = True) -> dict:
    """Attach manual engine records to matching queries and leave unmatched queries listed."""
    run = json.loads(json.dumps(run))  # deep copy via JSON
    grouped = group_by_query_engine(rows)
    matched_keys: set[str] = set()
    fetched = run.get("finished_at") or ""
    for q in run.get("queries") or []:
        qtext = q.get("query") or ""
        recs = records_for_query(qtext, grouped, fetched_at=fetched)
        if not recs:
            continue
        matched_keys.add(_norm_query(qtext))
        existing = list(q.get("engines") or [])
        if replace_same_engine:
            incoming = {r["engine"] for r in recs}
            existing = [e for e in existing if e.get("engine") not in incoming]
        existing.extend(recs)
        q["engines"] = existing
        q["manual_capture"] = True
    unmatched = []
    for qn, engines in grouped.items():
        if qn in matched_keys:
            continue
        sample = next(iter(next(iter(engines.values()))))
        qtext = sample.get("query") or ""
        recs = records_for_query(qtext, grouped, fetched_at=fetched)
        run.setdefault("queries", []).append({
            "query": qtext,
            "engines": recs,
            "manual_capture": True,
            "manual_only": True,
            "count": None,
            "note": "Operator browser capture only; this query was not in the live fan-out.",
        })
        unmatched.append(qtext)
    run["manual_ingest"] = {
        "rows": len(rows),
        "matched_queries": sorted(matched_keys),
        "unmatched_queries_added": unmatched,
        "note": "Manual captures are operator-supplied browser snapshots, not live adapter fetches. Domain-only rows are labeled url_precision=host|alias|label.",
    }
    return run
