"""Buried-gem finder and self-generated follow-up questions."""

from __future__ import annotations

import re
from urllib.parse import urlparse

from classify import classify_url
from metrics import canonicalize_url

SMALL_INDEXES = {"marginalia", "mojeek"}


def buried_gems(engines: list[dict], top: int = 3) -> list[dict]:
    """Academic/primary (and encyclopedia) sources only in a small index, or outside everyone else's top-N."""
    by_engine: dict[str, list[dict]] = {}
    for rec in engines:
        if rec.get("status") != "ok":
            continue
        by_engine[rec["engine"]] = list(rec.get("results") or [])

    url_map: dict[str, dict] = {}  # canon -> {url, title, tags, ranks{engine:rank}}
    for eng, rows in by_engine.items():
        for r in rows:
            url = r.get("url") or ""
            key = canonicalize_url(url)
            if not key:
                continue
            info = url_map.setdefault(key, {"url": url, "title": r.get("title") or "", "ranks": {}, "tags": classify_url(url).get("tags") or []})
            info["ranks"][eng] = r.get("rank")
            if not info["title"]:
                info["title"] = r.get("title") or ""

    gems = []
    others = [e for e in by_engine if e not in SMALL_INDEXES]
    for key, info in url_map.items():
        tags = info["tags"]
        if not any(t in tags for t in ("academic", "primary", "encyclopedia")):
            continue
        ranks = info["ranks"]
        only_small = set(ranks) <= SMALL_INDEXES and bool(ranks)
        hidden_from_others = False
        if others:
            hidden_from_others = all(ranks.get(e, 999) > top for e in others)
        if only_small or hidden_from_others:
            gems.append(
                {
                    "url": info["url"],
                    "title": info["title"],
                    "tags": tags,
                    "ranks": ranks,
                    "only_in_small_index": only_small,
                    "outside_others_top": hidden_from_others,
                }
            )
    gems.sort(key=lambda g: (0 if g["only_in_small_index"] else 1, min(g["ranks"].values())))
    return gems


def followups(query: str, engines: list[dict], gems: list[dict], parroting: list[dict]) -> list[dict]:
    """Propose alternative hypotheses and queries the operator did not type."""
    out: list[dict] = []
    seen = set()

    def add(kind: str, question: str, why: str) -> None:
        q = " ".join(question.split())
        if not q or q.lower() == query.lower() or q.lower() in seen:
            return
        seen.add(q.lower())
        out.append({"kind": kind, "question": q, "why": why})

    ok = [e for e in engines if e.get("status") == "ok" and e.get("results")]
    blocked = [e for e in engines if e.get("status") in {"blocked", "error"}]
    skipped = [e for e in engines if e.get("status") == "skipped"]

    if not ok:
        add("coverage", f"{query} site:.edu OR site:.gov", "No engine returned a list; try a primary-source operator query later (manual).")
    if blocked:
        add("method", "Prefer official search APIs for this topic (Brave/Mojeek/Bing keys)", f"Blocked/challenged: {', '.join(e['engine'] for e in blocked)}. Recorded as data, not bypassed.")
    if any(e.get("engine") == "marginalia" and e.get("status") == "ok" for e in ok) and any(s.get("engine") in {"brave", "bing", "mojeek"} for s in skipped):
        add("coverage", query, "Commercial web APIs were skipped for lack of keys; a keyed re-run would test whether those indexes bury or surface the same pages.")

    for g in gems[:5]:
        title = (g.get("title") or "").strip()
        host = urlparse(g.get("url") or "").hostname or ""
        if title:
            add("buried-gem", title, f"Primary/academic source buried or only in a small index ({', '.join(f'{k}#{v}' for k,v in g['ranks'].items())}).")
        if host:
            add("site-scope", f"{query} site:{host}", "Ask the same question restricted to the buried source's host.")

    # Data-void hypothesis: few official-looking hits
    inst = 0
    total = 0
    for e in ok:
        for r in e.get("results") or []:
            total += 1
            tags = ((r.get("credibility") or {}).get("tags")) or classify_url(r.get("url") or "").get("tags") or []
            if any(t in tags for t in ("academic", "primary")):
                inst += 1
    if total and inst / total < 0.15:
        add("hypothesis", f"{query} review OR archaeology OR history OR measurement", "Few institutional hits — possible data void or a phrasing that only fringe pages use. A more documentary phrasing may change who appears.")

    if parroting:
        add("hypothesis", parroting[0]["hits"][0].get("title") or query, "Near-identical titles on multiple domains — possible syndication or parroting; trace the earliest instance before treating the copies as independent confirmation.")

    # Phrase split: quoted proper nouns already in the query
    proper = re.findall(r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+", query)
    if not proper and len(query.split()) >= 3:
        add("phrasing", f"\"{query}\"", "Exact-phrase search to see whether this wording is a data void.")

    return out[:8]
