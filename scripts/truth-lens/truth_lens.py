#!/usr/bin/env python3
"""Truth Lens CLI — fan a query out to multiple search engines and compare ranks.

See docs/truth-lens/DESIGN.md. Official APIs are preferred. Challenges are not
bypassed. Non-direct egress fails closed. No mock result lists.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

# Allow running as a script: python3 scripts/truth-lens/truth_lens.py
sys.path.insert(0, str(Path(__file__).resolve().parent))

from classify import summarize as classify_results
from engines import DEFAULT_ENGINES, fan_out
from metrics import canonicalize_url, domain_diversity, pairwise_metrics
from report import render
from steering import compare_cells
from motive import attach_motives, title_parroting
from insights import buried_gems, followups
from ledger import append as ledger_append, entry as ledger_entry
from drift import compare_to_baseline, load_baseline, save_baseline
from graph import load as graph_load, merge as graph_merge, save as graph_save
from operators import expand as expand_operators, format_recipes
from llm import research_expand, resolve_backend

from session import DEFAULT_UA, EgressBlockedError, resolve_egress, resolve_profile

DEFAULT_QUERIES = [
    "Minoan labrys meaning",
    "Schumann resonance frequency",
    "Project Serpo",
]

# Key searchable claims from deliverables/pierce-the-t-novel/dossier.md
# (plus the three research queries). Used by: truth-lens query --preset dossier
DOSSIER_QUERIES = [
    "Minoan labrys meaning",
    "Schumann resonance frequency",
    "Project Serpo",
    "Peter crucified upside down",
    "inverted cross Saint Peter",
    "secondary rainbow Alexander's band",
    "Newgrange 110 Hz acoustics",
    "Ahnenerbe Crete labyrinth",
]

PRESETS = {
    "research": DEFAULT_QUERIES,
    "dossier": DOSSIER_QUERIES,
}


def _local_now() -> str:
    # Box clock is America/New_York; include numeric offset.
    return time.strftime("%Y-%m-%d %H:%M:%S %Z (UTC%z)")


def analyze_query(payload: dict) -> dict:
    ok_lists: dict[str, list[str]] = {}
    engines = []
    for rec in payload.get("engines") or []:
        rec = dict(rec)
        results = rec.get("results") or []
        if rec.get("status") == "ok" and results:
            classified = classify_results(results)
            rec["classification"] = {
                "tag_counts": classified["tag_counts"],
                "engine_marked_ads": classified["engine_marked_ads"],
                "commercial_or_ad_share": classified["commercial_or_ad_share"],
                "ad_share_engine_marked": classified["ad_share_engine_marked"],
                "heuristic": True,
            }
            rec["results"] = attach_motives(classified["results"])
            rec["diversity"] = domain_diversity([r.get("url") or "" for r in results])
            ok_lists[rec["engine"]] = [
                canonicalize_url(r.get("url") or "")
                for r in results
                if canonicalize_url(r.get("url") or "")
            ]
        engines.append(rec)
    payload["engines"] = engines
    payload["metrics"] = pairwise_metrics(ok_lists) if len(ok_lists) >= 2 else {"pairs": []}
    payload["compared_engines"] = list(ok_lists.keys())
    by_engine = {rec["engine"]: rec.get("results") or [] for rec in payload.get("engines") or [] if rec.get("status") == "ok"}
    payload["parroting"] = title_parroting(by_engine)
    payload["buried_gems"] = buried_gems(payload.get("engines") or [])
    payload["followups"] = followups(payload.get("query") or "", payload.get("engines") or [], payload["buried_gems"], payload["parroting"])
    return payload


def collect_limits(run: dict) -> list[str]:
    limits = [
        "Without Brave / Bing / Mojeek API keys those commercial web indexes are skipped, not scraped.",
        "DuckDuckGo HTML is requested only when robots allow it; a bot challenge is recorded as blocked and is not solved.",
        "SearXNG is used only at a self-hosted SEARXNG_URL; none was assumed.",
        "Wikipedia and OpenAlex are reference indexes (encyclopedia / academic), not general web engines. Low URL overlap with a web index is expected.",
        "Commercial and credibility tags are heuristics, not ground truth.",
        "Tor/VPN/SOCKS/residential egress is fail-closed and only live-tested when a proxy is actually configured.",
        "Cross-egress steering comparison is a pre-declared experiment, not a retry-after-block disguise.",
        "A single snapshot cannot separate ranking policy from IP/geo A/B tests.",
        "Truth Lens does not decide what is true; it measures agreement and placement.",
    ]
    observed = set()
    for q in run.get("queries") or []:
        for e in q.get("engines") or []:
            observed.add((e.get("engine"), e.get("status"), (e.get("reason") or "")[:160]))
    for eng, status, reason in sorted(observed):
        if status in {"skipped", "blocked", "error"}:
            limits.append(f"Observed: {eng} → {status}: {reason}")
    if run.get("egress_error"):
        limits.append(f"Egress fail-closed: {run['egress_error']}")
    return limits


def _normalize_argv(argv: list[str] | None) -> list[str]:
    """Allow `truth-lens query "…"`, `truth-lens --query "…"`, or `truth-lens "…"`."""
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in {"-h", "--help"}:
        return args
    if args[0] in {"query", "operators"}:
        return args
    return ["query"] + args


def _add_query_flags(p: argparse.ArgumentParser) -> None:
    p.add_argument("queries", nargs="*", help="Query strings (one or more).")
    p.add_argument("--query", action="append", dest="query_flags", default=[], help="Extra query (repeatable; legacy flag).")
    p.add_argument("--preset", choices=sorted(PRESETS), help="Use a built-in query set: research (3) or dossier (8 key claims).")
    p.add_argument("--count", type=int, default=10, help="Requested results per engine (default 10).")
    p.add_argument("--engine", action="append", dest="engines", help="Adapter name (repeatable). Default: all adapters.")
    p.add_argument("--out", type=Path, default=Path("/workspace/deliverables/truth-lens"), help="Output directory.")
    p.add_argument("--user-agent", default=None, help="Override User-Agent (default comes from --profile).")
    p.add_argument("--profile", default=None, help="Client profile: research (default, honest UA) or tor-browser-uniform.")
    p.add_argument(
        "--compare-egress",
        action="append",
        default=[],
        help="Pre-declared extra egress mode to compare (e.g. tor). Not a fallback after a block.",
    )
    p.add_argument("--predict", default=None, help="Optional prediction for the hypothesis ledger (applied to every query in this run).")
    p.add_argument("--baseline", type=Path, default=None, help="Previous canary snapshot to compare (JSON). If omitted, a new baseline is written.")
    p.add_argument("--claims", type=Path, default=None, help="Optional JSON map of query -> {tag, note} for the puzzle board (never invented).")
    p.add_argument("--backend", default=None, help="LLM backend: none (default), openai, ollama, venice. Core search does not need one.")
    p.add_argument("--expand", action="store_true", help="Attach deterministic operator recipes, and if a backend is ready, AXIOS follow-ups.")


def main(argv: list[str] | None = None) -> int:
    prog = argparse.ArgumentParser(
        prog="truth-lens",
        description="Compare search-engine rankings from clean, unauthenticated sessions. Official APIs preferred; challenges are recorded, not solved.",
    )
    sub = prog.add_subparsers(dest="cmd")
    q_parser = sub.add_parser("query", help="Fan one or more queries out to search engines and compare ranks.")
    _add_query_flags(q_parser)
    op = sub.add_parser("operators", help="Print OSINT / advanced-search operator recipes (no HTTP, no model required).")
    op.add_argument("query", help="The research query to build recipes for.")
    args = prog.parse_args(_normalize_argv(argv))
    if args.cmd == "operators":
        print(format_recipes(args.query), end="")
        return 0
    if args.cmd != "query":
        prog.print_help()
        return 2

    queries = list(args.queries or []) + list(args.query_flags or [])
    if args.preset:
        # Preset first, then any extra positional/flag queries.
        queries = list(PRESETS[args.preset]) + [q for q in queries if q not in PRESETS[args.preset]]
    if not queries:
        q_parser.error("pass a query, or use --preset research|dossier")
    engines = args.engines or DEFAULT_ENGINES
    out_dir: Path = args.out
    out_dir.mkdir(parents=True, exist_ok=True)
    profile = resolve_profile(args.profile)
    ua = args.user_agent or profile["user_agent"]

    try:
        egress = resolve_egress()
    except EgressBlockedError as exc:
        run = {
            "started_at": _local_now(),
            "finished_at": _local_now(),
            "user_agent": ua,
            "profile": {"id": profile["id"]},
            "count": args.count,
            "egress_error": str(exc),
            "egress": None,
            "queries": [],
        }
        run["limits"] = collect_limits(run)
        (out_dir / "results.json").write_text(json.dumps(run, indent=2, ensure_ascii=False) + "\n")
        (out_dir / "FINDINGS.md").write_text(render(run))
        print(f"egress fail-closed: {exc}", file=sys.stderr)
        return 2

    run = {
        "tool": "truth-lens",
        "version": "0.1.0",
        "started_at": _local_now(),
        "user_agent": ua,
        "profile": {"id": profile["id"], "notes": profile.get("notes"), "viewport_local": profile.get("viewport")},
        "count": args.count,
        "egress": {
            "mode": egress["mode"],
            "route": egress["route"],
            "exit_region": egress.get("exit_region"),
            "exit_class": egress.get("exit_class"),
        },
        "requested_engines": engines,
        "compare_egress": args.compare_egress or [],
        "llm_backend": resolve_backend(args.backend),
        "expand": bool(args.expand),
        "queries": [],
        "steering_comparisons": [],
    }

    extra_modes = [m.strip().lower() for m in (args.compare_egress or []) if m.strip()]
    extra_modes = [m for m in extra_modes if m != egress["mode"]]

    for q in queries:
        print(f"[truth-lens] querying {q!r} across {len(engines)} adapters (profile={profile['id']}, egress={egress['mode']}) …", flush=True)
        primary = analyze_query(fan_out(q, args.count, engines, ua, profile, egress))
        primary["operator_recipes"] = expand_operators(q)
        if args.expand:
            primary["axios_expand"] = research_expand(q, backend_name=args.backend)
        run["queries"].append(primary)
        for e in primary.get("engines") or []:
            n = len(e.get("results") or [])
            print(f"    {e.get('engine')}: {e.get('status')} n={n} ({e.get('reason')})", flush=True)

        alt_cells = {}
        for mode in extra_modes:
            try:
                alt_eg = resolve_egress(mode=mode)
            except EgressBlockedError as exc:
                print(f"    [compare-egress {mode}] fail-closed: {exc}", flush=True)
                alt_cells[mode] = {
                    "query": q,
                    "egress_error": str(exc),
                    "engines": [],
                    "egress": {"mode": mode, "route": "blocked"},
                }
                continue
            print(f"    [compare-egress {mode}] pre-declared cell, not a block-fallback …", flush=True)
            alt_cells[mode] = analyze_query(fan_out(q, args.count, engines, ua, profile, alt_eg))
        for mode, cell in alt_cells.items():
            label_a = f"{egress['mode']}+{profile['id']}"
            label_b = f"{mode}+{profile['id']}"
            run["steering_comparisons"].append(compare_cells(primary, cell, label_a, label_b))
            # Keep the alternate cell so the raw lists are not lost.
            run.setdefault("comparison_cells", []).append(cell)

    if extra_modes and not run.get("steering_comparisons"):
        run["limits_note"] = "compare-egress was requested but no comparison cells were produced"
    if extra_modes:
        run.setdefault("limits_pending", []).append(
            "Steering comparison was requested; treat cells that fail-closed as untested egress, not as engine steering."
        )

    run["finished_at"] = _local_now()
    run["limits"] = collect_limits(run)
    if run.get("limits_pending"):
        run["limits"].extend(run.pop("limits_pending"))

    # Hypothesis ledger, puzzle board, canary baseline / drift
    claims_path = args.claims
    if claims_path is None:
        default_claims = Path(__file__).resolve().parent / "claims" / "dossier.json"
        if args.preset == "dossier" and default_claims.exists():
            claims_path = default_claims
    claim_tags = {}
    if claims_path and claims_path.exists():
        raw_claims = json.loads(claims_path.read_text())
        claim_tags = raw_claims.get("claims") or raw_claims

    ledger_entries = []
    for q in run.get("queries") or []:
        statuses = {e.get("engine"): e.get("status") for e in (q.get("engines") or [])}
        n_ok = sum(1 for e in (q.get("engines") or []) if e.get("status") == "ok" and e.get("results"))
        ledger_entries.append(
            ledger_entry(
                q.get("query") or "",
                prediction=args.predict,
                test={
                    "engines": run.get("requested_engines"),
                    "count": args.count,
                    "profile": (run.get("profile") or {}).get("id"),
                    "egress": run.get("egress"),
                },
                result={
                    "statuses": statuses,
                    "compared_engines": q.get("compared_engines"),
                    "n_engines_with_lists": n_ok,
                    "buried_gems": len(q.get("buried_gems") or []),
                    "parroting_flags": len(q.get("parroting") or []),
                },
                next_questions=q.get("followups") or [],
                when=run.get("finished_at") or "",
            )
        )
    ledger_path = out_dir / "ledger.jsonl"
    ledger_append(ledger_path, ledger_entries)

    board_path = out_dir / "puzzle-board.json"
    board = graph_merge(graph_load(board_path), run, claim_tags)
    graph_save(board_path, board)
    run["puzzle_board_path"] = str(board_path)
    run["ledger_path"] = str(ledger_path)

    baseline_path = args.baseline
    written_baseline = out_dir / "baselines" / "latest.json"
    if baseline_path and baseline_path.exists():
        run["drift"] = compare_to_baseline(run, load_baseline(baseline_path))
    else:
        run["drift"] = {"flags": [], "note": "No prior baseline provided; writing one now. Longitudinal drift is untested until a later run."}
    save_baseline(written_baseline, run)
    run["baseline_written"] = str(written_baseline)

    results_path = out_dir / "results.json"
    findings_path = out_dir / "FINDINGS.md"
    results_path.write_text(json.dumps(run, indent=2, ensure_ascii=False) + "\n")
    findings_path.write_text(render(run))
    print(f"[truth-lens] wrote {results_path}, {findings_path}, {ledger_path}, {board_path}, {written_baseline}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
