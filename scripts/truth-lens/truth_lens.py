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
from metrics import canonicalize_url, domain_diversity, pairwise_metrics, registrable_host
from report import render
from steering import compare_cells
from motive import attach_motives, title_parroting
from insights import buried_gems, followups
from ledger import append as ledger_append, entry as ledger_entry
from drift import compare_to_baseline, load_baseline, save_baseline
from graph import load as graph_load, merge as graph_merge, save as graph_save
from operators import expand as expand_operators, format_recipes
from llm import research_expand, resolve_backend
from manual_ingest import load_manual_dir, merge_into_run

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
    # Host-level comparison: needed when a manual capture only has display domains
    # (Google hid destination URLs). Canonical article URLs will not match https://en.wikipedia.org/.
    ok_hosts: dict[str, list[str]] = {}
    domain_only = []
    for rec in payload.get("engines") or []:
        if rec.get("status") != "ok" or not rec.get("results"):
            continue
        hosts = []
        precisions = set()
        for r in rec.get("results") or []:
            extra = r.get("extra") or {}
            if extra.get("url_precision"):
                precisions.add(extra["url_precision"])
            host = registrable_host(r.get("url") or "") or (r.get("url") or "")
            if host:
                hosts.append(host)
        if hosts:
            ok_hosts[rec["engine"]] = hosts
        if precisions & {"host", "alias", "label"}:
            domain_only.append(rec["engine"])
    payload["metrics"]["host_pairs"] = pairwise_metrics(ok_hosts)["pairs"] if len(ok_hosts) >= 2 else []
    payload["metrics"]["host_level_note"] = (
        "host_pairs compare registrable domains. Use these when a capture is domain-only; URL-level Jaccard against article links will be near zero even when the same site leads."
        if domain_only else
        "host_pairs compare registrable domains of the same lists as the URL-level pairs."
    )
    if domain_only:
        payload["domain_only_engines"] = domain_only
    by_engine = {rec["engine"]: rec.get("results") or [] for rec in payload.get("engines") or [] if rec.get("status") == "ok"}
    payload["parroting"] = title_parroting(by_engine)
    payload["buried_gems"] = buried_gems(payload.get("engines") or [])
    payload["followups"] = followups(payload.get("query") or "", payload.get("engines") or [], payload["buried_gems"], payload["parroting"])
    return payload


def collect_limits(run: dict) -> list[str]:
    limits = [
        "Without Brave / Bing / Mojeek API keys those commercial web indexes are skipped, not scraped.",
        "DuckDuckGo HTML is requested only when robots allow it; a bot challenge is recorded as blocked and is not solved.",
        "SearXNG is used only at a self-hosted SEARXNG_URL; public shared instances are not used.",
        "SearXNG upstream blocks/CAPTCHAs are recorded as data and are not solved; client identity is not rotated to slip a challenge.",
        "SearXNG's mojeek adapter is not used (it solves an Altcha CAPTCHA). Official MOJEEK_API_KEY remains the Mojeek path.",
        "Google Programmable Search (google_cse) is used only when GOOGLE_CSE_KEY and GOOGLE_CSE_CX are set; HTML is not scraped. A site-restricted CSE is not a Google web ranking.",
        "Manual captures (JSON/CSV from an operator's real browser) can be merged; they are not live fetches.",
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
    if args[0] in {"query", "operators", "merge"}:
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
    p.add_argument(
        "--manual",
        type=Path,
        default=None,
        help="Optional directory of operator browser captures (JSON/CSV) to merge after the live run.",
    )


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
    mp = sub.add_parser("merge", help="Merge operator browser captures into an existing results.json and recompute metrics.")
    mp.add_argument("--results", type=Path, required=True, help="Existing results.json from a live run.")
    mp.add_argument("--manual", type=Path, required=True, help="Directory or file of JSON/CSV captures.")
    mp.add_argument("--out", type=Path, default=None, help="Output directory (default: same as --results).")
    mp.add_argument("--claims", type=Path, default=None, help="Optional query -> {tag, note} map for the puzzle board.")
    args = prog.parse_args(_normalize_argv(argv))
    if args.cmd == "operators":
        print(format_recipes(args.query), end="")
        return 0
    if args.cmd == "merge":
        return cmd_merge(args)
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
    if getattr(args, "manual", None):
        run = maybe_merge_manual(run, args.manual)
        # Re-analyze after merge so metrics include the captured lists.
        run["queries"] = [analyze_query(q) if "engines" in q else q for q in (run.get("queries") or [])]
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



def _claim_tags(claims_path: Path | None, preset: str | None = None) -> dict:
    if claims_path is None:
        default_claims = Path(__file__).resolve().parent / "claims" / "dossier.json"
        if preset == "dossier" and default_claims.exists():
            claims_path = default_claims
    if claims_path and claims_path.exists():
        raw_claims = json.loads(claims_path.read_text())
        return raw_claims.get("claims") or raw_claims
    return {}


def maybe_merge_manual(run: dict, manual_path: Path | None) -> dict:
    if not manual_path:
        return run
    if not manual_path.exists():
        run.setdefault("manual_ingest", {"rows": 0, "note": f"manual path not found yet: {manual_path}"})
        print(f"[truth-lens] --manual {manual_path} not found; live results written without a capture merge.", flush=True)
        return run
    try:
        rows = load_manual_dir(manual_path)
    except Exception as exc:  # noqa: BLE001
        run.setdefault("manual_ingest", {"rows": 0, "error": str(exc)})
        print(f"[truth-lens] manual ingest failed: {exc}", flush=True)
        return run
    if not rows:
        run.setdefault("manual_ingest", {"rows": 0, "note": f"no capturable JSON/CSV in {manual_path} (example/README files are ignored)"})
        print(f"[truth-lens] no manual rows in {manual_path} (example/README ignored).", flush=True)
        return run
    merged = merge_into_run(run, rows)
    info = merged.get("manual_ingest") or {}
    print(
        f"[truth-lens] merged {info.get('rows')} manual row(s); "
        f"matched queries={info.get('matched_queries')}; unmatched={info.get('unmatched_queries')}",
        flush=True,
    )
    return merged


def write_run_outputs(run: dict, out_dir: Path, claim_tags: dict | None = None, predict: str | None = None) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    ledger_entries = []
    for q in run.get("queries") or []:
        statuses = {e.get("engine"): e.get("status") for e in (q.get("engines") or [])}
        n_ok = sum(1 for e in (q.get("engines") or []) if e.get("status") == "ok" and e.get("results"))
        ledger_entries.append(
            ledger_entry(
                q.get("query") or "",
                prediction=predict,
                test={
                    "engines": run.get("requested_engines"),
                    "count": run.get("count"),
                    "profile": (run.get("profile") or {}).get("id"),
                    "egress": run.get("egress"),
                    "manual_capture": bool(q.get("manual_capture")),
                },
                result={
                    "statuses": statuses,
                    "compared_engines": q.get("compared_engines"),
                    "n_engines_with_lists": n_ok,
                    "buried_gems": len(q.get("buried_gems") or []),
                    "parroting_flags": len(q.get("parroting") or []),
                },
                next_questions=q.get("followups") or [],
                when=run.get("finished_at") or run.get("merged_at") or "",
            )
        )
    ledger_path = out_dir / "ledger.jsonl"
    ledger_append(ledger_path, ledger_entries)

    board_path = out_dir / "puzzle-board.json"
    board = graph_merge(graph_load(board_path), run, claim_tags or {})
    graph_save(board_path, board)
    run["puzzle_board_path"] = str(board_path)
    run["ledger_path"] = str(ledger_path)

    written_baseline = out_dir / "baselines" / "latest.json"
    # Preserve existing baseline compare if the run already has drift from a prior --baseline.
    if "drift" not in run:
        run["drift"] = {"flags": [], "note": "No prior baseline provided; writing one now. Longitudinal drift is untested until a later run."}
    save_baseline(written_baseline, run)
    run["baseline_written"] = str(written_baseline)

    results_path = out_dir / "results.json"
    findings_path = out_dir / "FINDINGS.md"
    results_path.write_text(json.dumps(run, indent=2, ensure_ascii=False) + "\n")
    findings_path.write_text(render(run))
    print(f"[truth-lens] wrote {results_path}, {findings_path}, {ledger_path}, {board_path}, {written_baseline}", flush=True)


def cmd_merge(args) -> int:
    results_path: Path = args.results
    if not results_path.exists():
        print(f"results not found: {results_path}", file=sys.stderr)
        return 2
    run = json.loads(results_path.read_text())
    run = maybe_merge_manual(run, args.manual)
    run["queries"] = [analyze_query(q) if isinstance(q, dict) and "engines" in q else q for q in (run.get("queries") or [])]
    run["limits"] = collect_limits(run)
    run["merged_at"] = _local_now()
    out_dir = args.out or results_path.parent
    write_run_outputs(run, out_dir, claim_tags=_claim_tags(args.claims), predict=None)
    return 0



if __name__ == "__main__":
    raise SystemExit(main())
