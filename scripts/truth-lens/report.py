"""Render a findings markdown report from a real run (no invented results)."""

from __future__ import annotations

import json
from collections import Counter


def _fmt_share(url: str, n: int = 90) -> str:
    return url if len(url) <= n else url[: n - 1] + "…"


def render(run: dict) -> str:
    lines: list[str] = []
    lines.append("# Truth Lens findings")
    lines.append("")
    lines.append(f"- Run started (box-local clock, America/New_York if the box is set to that zone): **{run.get('started_at')}**")
    lines.append(f"- Run finished: **{run.get('finished_at')}**")
    lines.append(f"- User-Agent: `{run.get('user_agent')}`")
    prof = run.get("profile") or {}
    lines.append(f"- Profile: `{prof.get('id')}` (viewport recorded locally only: {prof.get('viewport_local')})")
    egress = run.get("egress") or {}
    lines.append(f"- Egress: mode=`{egress.get('mode')}`, route=`{egress.get('route')}`, exit_class=`{egress.get('exit_class')}`, exit_region=`{egress.get('exit_region')}`")
    if run.get("egress_error"):
        lines.append(f"- Egress error (fail-closed): {run['egress_error']}")
    lines.append(f"- Result count requested per engine: **{run.get('count')}**")
    lines.append("- Every engine status below is from a real HTTP call or an honest skip. Empty lists are not invented.")
    lines.append("")

    # Engine rollup across queries
    status_rows = []
    for q in run.get("queries") or []:
        for e in q.get("engines") or []:
            status_rows.append((e.get("engine"), e.get("status"), e.get("reason"), len(e.get("results") or [])))
    lines.append("## Engine outcomes (all queries)")
    lines.append("")
    lines.append("| Engine | Status | Results (last/any) | Reason |")
    lines.append("| --- | --- | --- | --- |")
    # summarize per engine
    by_eng: dict[str, list] = {}
    for q in run.get("queries") or []:
        for e in q.get("engines") or []:
            by_eng.setdefault(e.get("engine"), []).append(e)
    for name, recs in by_eng.items():
        statuses = ", ".join(sorted({r.get("status") or "?" for r in recs}))
        n_ok = [len(r.get("results") or []) for r in recs if r.get("status") == "ok"]
        n_txt = ", ".join(str(n) for n in n_ok) if n_ok else "0"
        reasons = sorted({(r.get("reason") or "")[:120] for r in recs})
        lines.append(f"| {name} | {statuses} | {n_txt} | {'; '.join(reasons)} |")
    lines.append("")

    for q in run.get("queries") or []:
        lines.append(f"## Query: {q.get('query')!r}")
        lines.append("")
        lines.append(f"Fetched at {q.get('fetched_at')}.")
        lines.append("")
        lines.append("### Per-engine lists")
        lines.append("")
        for e in q.get("engines") or []:
            n = len(e.get("results") or [])
            lines.append(f"**{e.get('engine')}** (`{e.get('kind')}`): status=`{e.get('status')}`, HTTP `{e.get('http_status')}`, {n} results, ads_count=`{e.get('ads_count')}`, latency=`{e.get('latency_ms')} ms`.")
            lines.append(f"Reason: {e.get('reason')}")
            if e.get("status") == "ok" and n:
                cred = (e.get("classification") or {}).get("tag_counts") or {}
                div = e.get("diversity") or {}
                share = (e.get("classification") or {}).get("commercial_or_ad_share")
                lines.append(f"Diversity: unique_domains={div.get('unique_domains')} / {div.get('n')} (ratio {div.get('unique_ratio')}), Shannon entropy {div.get('shannon_entropy_bits')} bits. Commercial/ad heuristic share: {share}. Tag counts: {cred}.")
                lines.append("")
                lines.append("| Rank | Title | URL | Tags | Motive | Who profits? |")
                lines.append("| --- | --- | --- | --- | --- | --- |")
                for r in e.get("results") or []:
                    tags = ",".join(((r.get("credibility") or {}).get("tags")) or [])
                    title = (r.get("title") or "").replace("|", "\\|")
                    mot = r.get("motive") or {}
                    mt = ",".join(mot.get("motive_tags") or [])
                    who = (mot.get("who_profits") or "").replace("|", "\\|")
                    lines.append(f"| {r.get('rank')} | {title} | {_fmt_share(r.get('url') or '')} | {tags} | {mt} | {who} |")
            lines.append("")

        recipes = q.get("operator_recipes") or []
        if recipes:
            lines.append("### Operator recipes (deterministic)")
            lines.append("")
            for r in recipes[:8]:
                lines.append(f"- **{r.get('intent')}** (`{r.get('engines')}`): `{r.get('query')}`")
            lines.append("")
        ax = q.get("axios_expand") or {}
        if ax:
            lines.append("### AXIOS Eye of Truth expansion")
            lines.append("")
            lines.append(f"Backend `{ax.get('backend')}` status=`{ax.get('status')}` model=`{ax.get('model')}`.")
            if ax.get("text"):
                lines.append("")
                lines.append(ax["text"])
            elif ax.get("reason"):
                lines.append(f"No completion: {ax.get('reason')}")
            lines.append("")
        gems = q.get("buried_gems") or []
        if gems:
            lines.append("### Buried gems (academic/primary in a small index or outside others' top 3)")
            lines.append("")
            lines.append("| Title | URL | Tags | Ranks | Why |")
            lines.append("| --- | --- | --- | --- | --- |")
            for g in gems:
                why = []
                if g.get("only_in_small_index"):
                    why.append("only in small index")
                if g.get("outside_others_top"):
                    why.append("outside others' top 3")
                ranks = ", ".join(f"{k}#{v}" for k, v in (g.get("ranks") or {}).items())
                title = (g.get("title") or "").replace("|", "\\|")
                lines.append(f"| {title} | {_fmt_share(g.get('url') or '')} | {','.join(g.get('tags') or [])} | {ranks} | {', '.join(why)} |")
            lines.append("")
        if q.get("parroting"):
            lines.append("### Possible parroting (near-identical titles on different domains)")
            lines.append("")
            for fl in q.get("parroting") or []:
                lines.append(f"- `{fl.get('normalized_title')}` on {', '.join(fl.get('distinct_domains') or [])}")
            lines.append("")
        fups = q.get("followups") or []
        if fups:
            lines.append("### Self-generated follow-ups")
            lines.append("")
            for fu in fups:
                lines.append(f"- **{fu.get('kind')}:** {fu.get('question')} — {fu.get('why')}")
            lines.append("")

        metrics = q.get("metrics") or {}
        pairs = metrics.get("pairs") or []
        if not pairs:
            lines.append("No pairwise metrics: fewer than two engines returned a non-empty list for this query.")
            lines.append("")
            continue
        lines.append("### Pairwise overlap")
        lines.append("")
        lines.append("| Pair | Jaccard all | Jaccard@5 | Jaccard@10 | RBO (p=0.9, extrapolated) | RBO residual | Shared URLs |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- |")
        for p in pairs:
            a, b = p["engines"]
            rbo = p.get("rbo") or {}
            shared = p.get("shared_urls") or []
            share_txt = str(len(shared))
            if shared:
                share_txt += ": " + "; ".join(_fmt_share(u, 60) for u in shared[:5])
                if len(shared) > 5:
                    share_txt += " …"
            lines.append(
                f"| {a} vs {b} | {p.get('jaccard_all')} | {p.get('jaccard_at_5')} | {p.get('jaccard_at_10')} | {rbo.get('rbo')} | {rbo.get('residual')} | {share_txt} |"
            )
        lines.append("")
        lines.append("### Buried in one engine, top in another")
        lines.append("")
        any_diff = False
        for p in pairs:
            diffs = p.get("buried_vs_top") or []
            if not diffs:
                continue
            any_diff = True
            a, b = p["engines"]
            lines.append(f"*{a} vs {b}* (top-3 of one is missing or rank > 10 on the other):")
            lines.append("")
            lines.append("| URL | In | Rank | Other engine | Other rank | Status |")
            lines.append("| --- | --- | --- | --- | --- | --- |")
            for d in diffs:
                lines.append(
                    f"| {_fmt_share(d.get('url') or '')} | {d.get('in')} | {d.get('rank')} | {d.get('other_engine')} | {d.get('other_rank')} | {d.get('status')} |"
                )
            lines.append("")
        if not any_diff:
            lines.append("No top-3 URL was missing or buried past rank 10 on the paired engine (among engines with results).")
            lines.append("")

    comps = run.get("steering_comparisons") or []
    if comps:
        lines.append("## Cross-egress steering comparisons")
        lines.append("")
        lines.append("These are pre-declared cells, not retries after a block.")
        lines.append("")
        for c in comps:
            lines.append(f"### {c.get('query')!r}: {c.get('cells')}")
            lines.append("")
            lines.append(f"- Challenge counts: {c.get('challenge_count')}")
            lines.append(f"- Rate-limit counts: {c.get('rate_limit_count')}")
            lines.append(f"- Result totals: {c.get('result_total')} (delta {c.get('result_total_delta')})")
            lines.append(f"- ccTLD counts: {c.get('cctld_skew')}")
            for pe in c.get("per_engine_overlap") or []:
                rbo = (pe.get("rbo") or {}).get("rbo")
                lines.append(f"- {pe.get('engine')}: Jaccard@10={pe.get('jaccard_at_10')}, RBO={rbo}")
            lines.append("")
            lines.append(c.get("note") or "")
            lines.append("")

    drift = run.get("drift") or {}
    if drift:
        lines.append("## Canary / longitudinal drift")
        lines.append("")
        lines.append(drift.get("note") or "")
        flags = drift.get("flags") or []
        if flags:
            lines.append("")
            lines.append("| Query | Engine | Flag | Jaccard | RBO | Before | After |")
            lines.append("| --- | --- | --- | --- | --- | --- | --- |")
            for f in flags:
                lines.append(
                    f"| {f.get('query')} | {f.get('engine')} | {f.get('flag')} | {f.get('jaccard_all')} | {f.get('rbo')} | {f.get('before_status')} | {f.get('after_status')} |"
                )
        else:
            lines.append("No drift flags this run (or no prior baseline).")
        lines.append("")

    lines.append("## Limits of this run")
    lines.append("")
    for item in run.get("limits") or []:
        lines.append(f"- {item}")
    lines.append("")
    lines.append("Truth Lens measures agreement and placement. It does not decide what is true.")
    lines.append("")
    return "\n".join(lines)
