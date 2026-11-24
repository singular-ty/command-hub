#!/usr/bin/env python3
"""Five research lenses on the *same* real Truth Lens result lists.

Rule-based scoring always runs. An optional local LLM (Ollama, etc.) may add a
short reading per lens; it is prompted with the supplied URLs only. Completions
are recorded as-is or skipped — never invented.

  python3 archetypes.py --results DIR/results.json --out DIR/archetypes
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

from classify import classify_url
from metrics import canonicalize_url, jaccard, pairwise_metrics
from llm import complete, load_system_prompt, resolve_backend

LENSES = ("skeptic", "mystic", "historian", "investigator", "engineer")
PROMPT_DIR = Path(__file__).resolve().parent / "prompts" / "archetypes"

MECH_RE = re.compile(
    r"\b(\d+(\.\d+)?\s*(hz|khz|mhz|db|°|cm|m\b|kg)|frequency|measurement|method|instrument|spectrum|acoustic|resonance|fft|reproduc)\b",
    re.I,
)
DATE_RE = re.compile(r"\b(1[0-9]{3}|20[0-2][0-9]|century|c\.\s*\d|BCE|CE|AD\b|orig[ie]n|eusebius|acts of)\b", re.I)
TRADITION_RE = re.compile(r"\b(ritual|sacred|symbol|tradition|spiritual|consciousness|myth|gnosis|temple|mystic)\b", re.I)


def _rows(query_payload: dict) -> list[dict]:
    rows = []
    for rec in query_payload.get("engines") or []:
        if rec.get("status") != "ok":
            continue
        for r in rec.get("results") or []:
            url = r.get("url") or ""
            key = canonicalize_url(url)
            if not key:
                continue
            cred = (r.get("credibility") or {}) if r.get("credibility") else classify_url(url)
            tags = cred.get("tags") or classify_url(url).get("tags") or []
            motive = r.get("motive") or {}
            rows.append(
                {
                    "url": url,
                    "key": key,
                    "title": r.get("title") or "",
                    "snippet": r.get("snippet") or "",
                    "engine": rec.get("engine"),
                    "rank": r.get("rank"),
                    "tags": tags,
                    "motive_tags": motive.get("motive_tags") or [],
                }
            )
    return rows


def _score(lens: str, row: dict) -> float:
    title = f"{row['title']} {row['snippet']}"
    tags = set(row.get("tags") or [])
    mot = set(row.get("motive_tags") or [])
    s = 0.0
    if "academic" in tags:
        s += 3
    if "primary" in tags:
        s += 3
    if "encyclopedia" in tags:
        s += 2
    if "commercial" in tags or "ad-seo" in mot:
        s -= 2
    if "blog" in tags:
        s -= 1
    if "ideological" in mot:
        s -= 2
    # rank: earlier is slightly better, per engine appearance
    try:
        s += max(0, 4 - int(row.get("rank") or 9) * 0.3)
    except Exception:
        pass
    if lens == "skeptic":
        if "academic" in tags or "primary" in tags:
            s += 1
        if TRADITION_RE.search(title) and not MECH_RE.search(title) and "academic" not in tags:
            s -= 1.5
    elif lens == "mystic":
        if TRADITION_RE.search(title):
            s += 2
        if "encyclopedia" in tags:
            s += 0.5
        if "blog" in tags:
            s += 0.5  # testimony; still not a measurement
    elif lens == "historian":
        if DATE_RE.search(title):
            s += 2
        if "primary" in tags or "encyclopedia" in tags:
            s += 1
        if row.get("engine") == "openalex":
            s += 0.5
    elif lens == "investigator":
        if "parroting" in mot:
            s += 1
        if row.get("engine") == "marginalia":
            s += 0.8
        if "unknown" in mot or "unknown" in tags:
            s += 0.3
    elif lens == "engineer":
        if MECH_RE.search(title):
            s += 3
        if row.get("engine") == "openalex":
            s += 1
        if TRADITION_RE.search(title) and not MECH_RE.search(title):
            s -= 1
    return s


def _dedupe_best(rows: list[dict], lens: str) -> list[dict]:
    best: dict[str, dict] = {}
    for r in rows:
        scored = dict(r)
        scored["score"] = round(_score(lens, r), 3)
        prev = best.get(r["key"])
        if prev is None or scored["score"] > prev["score"]:
            best[r["key"]] = scored
    return sorted(best.values(), key=lambda x: (-x["score"], x.get("rank") or 99))


def lens_reading(lens: str, query: str, ranked: list[dict], dossier_tag: dict | None) -> dict:
    top = ranked[:5]
    doubt = [r for r in ranked if r["score"] < 0][:5]
    return {
        "lens": lens,
        "query": query,
        "dossier_tag": dossier_tag,
        "top": [{"url": r["url"], "title": r["title"], "score": r["score"], "engine": r["engine"], "tags": r["tags"]} for r in top],
        "discount": [{"url": r["url"], "title": r["title"], "score": r["score"], "engine": r["engine"]} for r in doubt],
        "trust_keys": [r["key"] for r in top],
    }


def _prompt_for(lens: str) -> str:
    p = PROMPT_DIR / f"{lens}.md"
    return p.read_text(encoding="utf-8") if p.exists() else f"You are the {lens} lens. Do not invent sources."


def llm_reading(lens: str, brief: str, backend_name: str | None) -> dict:
    cfg = resolve_backend(backend_name)
    messages = [
        {"role": "system", "content": _prompt_for(lens)},
        {"role": "user", "content": brief},
    ]
    return complete(messages, backend=cfg, temperature=0.2, max_tokens=700, timeout=90)


def mission_brief(run: dict, claim_tags: dict) -> str:
    parts = [
        "Here are the REAL result lists from a Truth Lens run. Comment only on these URLs and titles. Do not add sources.",
        f"Run started: {run.get('started_at')}. Egress: {run.get('egress')}.",
        "",
    ]
    for q in run.get("queries") or []:
        query = q.get("query") or ""
        tag = claim_tags.get(query) or {}
        parts.append(f"## Query: {query}")
        if tag:
            parts.append(f"Operator dossier tag: {tag.get('tag')} — {tag.get('note')}")
        for rec in q.get("engines") or []:
            st = rec.get("status")
            n = len(rec.get("results") or [])
            parts.append(f"- engine {rec.get('engine')}: {st} ({n} results). Reason: {rec.get('reason')}")
            for r in (rec.get("results") or [])[:8]:
                parts.append(f"    {r.get('rank')}. {r.get('title')} — {r.get('url')}")
        parts.append("")
    parts.append("Write one brief for the whole mission under your lens. Then bullets per query if needed.")
    return "\n".join(parts)


def compare(readings_by_query: dict[str, dict]) -> dict:
    """readings_by_query[query][lens] = lens_reading"""
    pairs_out = []
    per_query = {}
    for query, by_lens in readings_by_query.items():
        lists = {lens: data.get("trust_keys") or [] for lens, data in by_lens.items()}
        metrics = pairwise_metrics(lists) if len(lists) >= 2 else {"pairs": []}
        # agreement: keys in at least 3 lenses' top
        from collections import Counter
        c = Counter()
        for keys in lists.values():
            c.update(keys[:5])
        shared = [k for k, n in c.items() if n >= 3]
        unique = {lens: [k for k in keys[:5] if c[k] == 1] for lens, keys in lists.items()}
        per_query[query] = {
            "pairwise": metrics["pairs"],
            "shared_by_at_least_three_lenses": shared,
            "unique_to_lens": unique,
        }
    # mission-level: union top keys per lens, then jaccard
    union = {}
    for query, by_lens in readings_by_query.items():
        for lens, data in by_lens.items():
            union.setdefault(lens, [])
            for k in data.get("trust_keys") or []:
                if k not in union[lens]:
                    union[lens].append(k)
    mission_pairs = pairwise_metrics(union)["pairs"] if len(union) >= 2 else []
    return {"per_query": per_query, "mission_pairwise": mission_pairs, "mission_trust_lists": union}


def run_archetypes(results_path: Path, out_dir: Path, backend: str | None, claims_path: Path | None) -> dict:
    run = json.loads(results_path.read_text())
    claim_tags = {}
    if claims_path and claims_path.exists():
        raw = json.loads(claims_path.read_text())
        claim_tags = raw.get("claims") or raw
    readings = {}
    rule = {}
    for q in run.get("queries") or []:
        query = q.get("query") or ""
        rows = _rows(q)
        rule[query] = {}
        for lens in LENSES:
            ranked = _dedupe_best(rows, lens)
            rule[query][lens] = lens_reading(lens, query, ranked, claim_tags.get(query))
    comparison = compare(rule)
    brief = mission_brief(run, claim_tags)
    llm_out = {}
    # Only call the model if a backend is explicitly requested or an env backend is ready.
    cfg = resolve_backend(backend)
    if cfg.get("status") == "ready":
        for lens in LENSES:
            llm_out[lens] = llm_reading(lens, brief, backend)
    else:
        llm_out = {"status": cfg.get("status"), "reason": cfg.get("reason"), "backend": cfg.get("id")}
    out_dir.mkdir(parents=True, exist_ok=True)
    payload = {
        "lenses": list(LENSES),
        "backend": cfg,
        "rule_based": rule,
        "comparison": comparison,
        "llm": llm_out,
        "note": (
            "Rule-based scores use the same real SERP rows for every lens. "
            "LLM readings, when present, were prompted with those rows only. "
            "A 0.5B local model is weak; treat completions as drafts and the comparison tables as the hard evidence."
        ),
    }
    (out_dir / "archetypes.json").write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n")
    (out_dir / "ARCHETYPES.md").write_text(_markdown(payload, run), encoding="utf-8")
    return payload


def _markdown(payload: dict, run: dict) -> str:
    lines = ["# Archetype lenses on the live Truth Lens run", ""]
    lines.append(payload.get("note") or "")
    lines.append("")
    lines.append(f"Backend: `{payload.get('backend')}`")
    lines.append("")
    lines.append("## Mission-level agreement (Jaccard / RBO of each lens's trust lists)")
    lines.append("")
    lines.append("| Pair | Jaccard | RBO |")
    lines.append("| --- | --- | --- |")
    for p in (payload.get("comparison") or {}).get("mission_pairwise") or []:
        a, b = p["engines"]
        rbo = (p.get("rbo") or {}).get("rbo")
        lines.append(f"| {a} vs {b} | {p.get('jaccard_all')} | {rbo} |")
    lines.append("")
    for query, by_lens in (payload.get("rule_based") or {}).items():
        lines.append(f"## Query: {query}")
        lines.append("")
        cq = ((payload.get("comparison") or {}).get("per_query") or {}).get(query) or {}
        shared = cq.get("shared_by_at_least_three_lenses") or []
        lines.append(f"Shared in ≥3 lenses' top five (canonical URLs): {shared or 'none'}")
        lines.append("")
        for lens, data in by_lens.items():
            lines.append(f"### {lens}")
            tag = data.get("dossier_tag") or {}
            if tag:
                lines.append(f"Dossier tag: `{tag.get('tag')}` — {tag.get('note')}")
            for r in data.get("top") or []:
                lines.append(f"- ({r['score']}) {r['title']} — {r['url']} [{r['engine']}]")
            lines.append("")
    llm = payload.get("llm") or {}
    if isinstance(llm, dict) and any(k in LENSES for k in llm):
        lines.append("## Model readings (optional)")
        lines.append("")
        for lens in LENSES:
            rec = llm.get(lens) or {}
            lines.append(f"### {lens} (model `{rec.get('model')}` status=`{rec.get('status')}`)")
            lines.append("")
            if rec.get("text"):
                lines.append(rec["text"])
            else:
                lines.append(rec.get("reason") or "no completion")
            lines.append("")
    elif isinstance(llm, dict):
        lines.append(f"No model readings: {llm}")
        lines.append("")
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--results", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--backend", default=None)
    p.add_argument("--claims", type=Path, default=Path(__file__).resolve().parent / "claims" / "dossier.json")
    args = p.parse_args(argv)
    run_archetypes(args.results, args.out, args.backend, args.claims)
    print(f"wrote {args.out / 'ARCHETYPES.md'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
