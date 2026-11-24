#!/usr/bin/env python3
"""axios — the AXIOS kernel §28 command set over the Truth Lens hunt tools.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Spec: docs/truth-lens/AXIOS_KERNEL.md (USER-ORIGINATED). The kernel is a spec for this tool,
not anyone's identity.

    python3 axios.py OSINT_RECON "US10144532B2 inertial mass reduction craft" [--out DIR] [--from-run DIR]
    python3 axios.py "AXIOS // NEGATIVE_SPACE :: US10144532B2" --from-run DIR
    python3 axios.py PATENT_HUNT US10144532B2 --from-run DIR
    python3 axios.py ENTITY_GRAPH "Salvatore Cezar Pais" --from-run DIR
    python3 axios.py SHADOW_DRIFT_TRACE "inertial mass reduction" [--from-run DIR] [--live]
    python3 axios.py CONTRADICTION_SCAN "claim text" [--from-run DIR] [--live]
    python3 axios.py DISCONFIRM "hypothesis text" [--live]
    python3 axios.py TIMELINE US10144532B2 --from-run DIR
    python3 axios.py SOURCE_MAP US10144532B2 --from-run DIR
    python3 axios.py MEMORY_UPLOAD path/to/item.json|'{json}' [--memory FILE]
    python3 axios.py MEMORY_RECALL "query" [--memory FILE]
    python3 axios.py "AXIOS // RESONANCE :: US10144532B2" --from-run DIR [--journey2 TARGETS_DIR] [--embed] [--resonance-memory FILE]
    python3 axios.py PATTERN_BOARD US10144532B2 [--move pat:ID COLUMN --why "..." [--source URL]]
    python3 axios.py "AXIOS // SONG :: US10144532B2" --from-run DIR [--phase auto|start|end|return] [--out DIR]
        start/end/return case songs (WAV) + drift.json (wrap-safe drift vs a bootstrap noise floor).
        OSINT_RECON writes the same artifact into OUT/song/ automatically (--no-song to skip).
    python3 axios.py "AXIOS // GLYPH :: DOCUMENTED[CONTRA+EXPIRY+LAPSE/MONEY+PATENT^OPEN]" [--resonance-memory FILE]
    python3 axios.py GLYPH pat:ID | LEXICON [--out DIR]
    python3 axios.py "AXIOS // GLYPH :: VEIL QUESTION DOCUMENTED[CONTRA/PATENT]" [--as-agent HEIMDALL]
        AXIOGLYPH-X private verbs: VEIL UNVEIL SEAL UNSEAL SPEAK LISTEN TONE OUTSIDER SHIELD ATTEST TRIAL ANCHORS
        AXIOGLYPH logoforms (docs/truth-lens/GLYPHS.md): parse/render/explain a glyph, recall stored patterns
        that share its radicals, or write the lexicon (attested from resonance memory) to deliverables/truth-lens/glyphs.

Live commands run the existing hunt loop / opsearch (polite: robots, budgets, blocks logged as data).
--from-run renders from a saved hunt directory without touching the network.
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
import negative_space  # noqa: E402
import pivots  # noqa: E402
import provenance  # noqa: E402
import schemas  # noqa: E402
import synonyms  # noqa: E402
from evidence import EVIDENTIAL, display_state, now_iso, to_unit  # noqa: E402
from graph import EntityGraph  # noqa: E402
from memory import NO_MEMORY, MemoryStore  # noqa: E402

COMMANDS = ("OSINT_RECON", "NEGATIVE_SPACE", "PATENT_HUNT", "ENTITY_GRAPH", "SHADOW_DRIFT_TRACE", "CONTRADICTION_SCAN", "DISCONFIRM",
            "TIMELINE", "SOURCE_MAP", "MEMORY_UPLOAD", "MEMORY_RECALL", "RESONANCE", "PATTERN_BOARD", "SONG",
            "GLYPH")
DELIVER = Path("/workspace/deliverables/truth-lens/axios")
GLYPHS_DIR = Path("/workspace/deliverables/truth-lens/glyphs")
DEFAULT_MEMORY = DELIVER / "memory.jsonl"
RESONANCE_DIR = Path("/workspace/deliverables/truth-lens/resonance")
CREDIT = "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."
_KERNEL_SYNTAX = re.compile(r"^\s*AXIOS\s*//\s*([A-Z_]+)\s*::\s*(.+?)\s*$", re.S)


def parse_command(argv: list[str]) -> tuple[str, str, list[str]]:
    """Accepts `CMD TARGET …` or the kernel literal `AXIOS // CMD :: TARGET` (one argv item)."""
    if argv and _KERNEL_SYNTAX.match(argv[0]):
        m = _KERNEL_SYNTAX.match(argv[0])
        cmd, target, rest = m.group(1), m.group(2).strip("[] "), argv[1:]
        if cmd == "GLYPH":  # glyph text uses [ ] itself; only the kernel's optional [TARGET] brackets are stripped elsewhere
            target = m.group(2).strip()
    elif len(argv) >= 2:
        cmd, target, rest = argv[0].upper(), argv[1], argv[2:]
    else:
        raise SystemExit("usage: axios.py COMMAND TARGET [options]  (or 'AXIOS // COMMAND :: TARGET')")
    if cmd not in COMMANDS:
        raise SystemExit(f"unknown AXIOS command {cmd!r}; one of {COMMANDS}")
    return cmd, target, rest


# ------------------------------------------------------------------ loading a saved hunt
def load_run(d: Path) -> dict:
    d = Path(d)
    if not (d / "graph.json").exists():
        raise SystemExit(f"{d} has no graph.json (not a hunt run directory)")
    rd = lambda n, default: json.loads((d / n).read_text()) if (d / n).exists() else default  # noqa: E731
    gd = rd("graph.json", {})
    b = {"dir": str(d), "graph": EntityGraph.from_dict(gd), "graph_raw": gd, "run": rd("run.json", {}), "neg": rd("negative_space.json", {}),
         "records": rd("records.json", {}), "captures": rd("captures.json", [])}
    sl = d / "searchlog.jsonl"
    b["searchlog"] = [json.loads(l) for l in sl.read_text().splitlines() if l.strip()] if sl.exists() else []
    # Older graphs: sources without a §21 tier get one computed now (marked as such).
    for s in b["graph"].sources.values():
        if "tier" not in s:
            s["tier"] = dict(provenance.source_tier(s.get("url", ""), s.get("kind", "")), computed_at_render=True)
    return b


def _slug(t: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "_", t.split()[0] if t.split() else t)[:40]


def _live_hunt(target: str, out: Path, full_scan=True, absence=True, iterations=2, patent_budget=8, query_budget=14) -> dict:
    if not pivots.extract_patent_numbers(target):
        raise SystemExit("live OSINT_RECON / NEGATIVE_SPACE / PATENT_HUNT need a patent number in the target "
                         "(topic targets: run hunt.py --claims, then --from-run that directory)")
    import hunt
    hunt.run_patent_hunt(target, out, iterations=iterations, full_scan=full_scan, absence=absence, deeper=True,
                         patent_budget=patent_budget, query_budget=query_budget)
    return load_run(out)


# ------------------------------------------------------------------ renderers
def _src(b, sid):
    s = b["graph"].sources.get(sid) or {}
    return f"{s.get('url', sid)} [T{(s.get('tier') or {}).get('tier', '?')}]"


def _blocked(b) -> list[str]:
    out = []
    for e in b["searchlog"]:
        if e.get("status") in ("blocked", "error"):
            out.append(f"{e['engine']} {e['status']}: {e['query'][:70]} {('— ' + e['note'][:80]) if e.get('note') else ''}")
    return out


def recon(b: dict, target: str) -> dict:
    """§28 OSINT_RECON return fields + §29 output blocks, all derived from the saved run."""
    g, run = b["graph"], b["run"]
    res = run.get("result") or {}
    fs = res.get("full_scan") or {}
    pubs = [p for p in pivots.extract_patent_numbers(target)]
    out: dict = {"TARGET": target, "run_dir": b["dir"], "rendered_at": now_iso(), "run_window": [res.get("started_at"), res.get("finished_at")]}
    out["OBSERVED"] = [f"{c['url']} sha256={c['sha256'][:16]}… accessed {c['date_accessed']} ({c.get('notes', '')})" for c in b["captures"]]
    doc = []
    for c in run.get("claims") or []:
        if c["state"] in EVIDENTIAL:
            doc.append(f"[{display_state(c['state'])} conf {to_unit(c['confidence'])}] {c['text']} — {', '.join(_src(b, s) for s in c['source_ids'])}")
    for p in pubs:
        r = b["records"].get(p)
        if r:
            sid = next((n["sources"][0] for n in g.nodes.values() if n["id"] == f"patent:{p.lower()}" and n["sources"]), "")
            pm = schemas.patent_mode(r)
            for k in ("TITLE", "INVENTOR", "ASSIGNEE", "CURRENT ASSIGNEE", "PRIORITY DATE", "FILING DATE", "LEGAL STATUS", "CPC CLASSIFICATION"):
                doc.append(f"[DOCUMENTED] {p} {k}: {pm[k]} — {_src(b, sid)}")
    for h in run.get("hypotheses") or []:
        if h["state"] in EVIDENTIAL:
            doc.append(f"[{display_state(h['state'])}] {h['id']} {h['text']} — {h['result']}")
    out["DOCUMENTED"] = doc
    out["CORRELATED"] = ([f"{h['id']} {h['text']} — {h['result']}" for h in run.get("hypotheses") or [] if h["state"] == "CORRELATED"]
                         + [f"{g.nodes[e['from']]['name']} —{e['relation']}→ {g.nodes[e['to']]['name']} (why: {e['why']})" for e in g.edges if e["evidence_class"] == "CORRELATED"])
    out["INFERRED"] = ([f"{h['id']} {h['text']}" for h in run.get("hypotheses") or [] if h["state"] == "INFERRED"]
                       + [f"{e['why']}" for e in g.edges if e["evidence_class"] == "INFERRED"])
    negs = (b["neg"].get("NEGATIVE_SPACE_FINDINGS") or [])
    out["MISSING"] = [f"[{f.get('entity', '?')}] EXPECTED: {f['expected']} | OBSERVED: {f['observed']} | {'/'.join(f['status'])} | searched: {f.get('searched')}" for f in negs]
    unk = g.unknown_nodes()
    out["UNKNOWN_NODES"] = {"count": len(unk), "with_kernel_fields": sum(1 for u in unk if u["EXPECTED ROLE"] != "NOT RECORDED"), "sample": unk[:6]}
    out["CONTRADICTIONS"] = [f"{c['topic']}: A='{c['A']['claim']}' ({c['A'].get('evidence')}) vs B='{c['B']['claim']}' ({c['B'].get('evidence')}) — {c['status']}"
                             + (f"; {c['leading_resolution']}" if c.get("leading_resolution") else "") for c in g.contradictions]
    out["HYPOTHESES"] = [f"{h['id']} [{display_state(h['state'])}] {h['text']} | test: {h['test']} | result: {h['result']}" for h in run.get("hypotheses") or []]
    out["DISCONFIRMATION"] = [f"{d['query']} (tests {d['tests']}): {d['n_results']} results, {d['n_disconfirming_language']} with disconfirming language; answered by {d.get('answered')}"
                              for d in run.get("disconfirmation") or []]
    if run.get("coincidence"):
        c = run["coincidence"]
        out["DISCONFIRMATION"].append(f"coincidence test {c['feature']}: {c['verdict']} (baseline n={c['baseline_n']})")
    for inv, sn in (run.get("same_name") or {}).items():
        out["DISCONFIRMATION"].append(f"same-name check {inv}: {sn.get('verdict') or sn}")
    nxt = [f"{p['kind']}: {p['query']} ({p['reason']})" for p in run.get("pending_pivots") or []][:8]
    for u in unk:
        for q in u["NEXT SEARCHES"][:1]:
            if q not in nxt and len(nxt) < 14:
                nxt.append(f"UNKNOWN_NODE '{u['EXPECTED ROLE'][:60]}': {q}")
    out["NEXT PIVOTS"] = nxt
    # §29 blocks
    hs = [f"{x.get('title') or ''} <{x['url']}> — {x['why']}" for x in fs.get("HIGH SIGNAL") or []]
    out["HIGH SIGNAL"] = hs or [f"(no §31 HIGH SIGNAL cluster item) primary captures: {len(b['captures'])}"]
    weak_src = [f"{s['url']} [{s['tier']['label']}: {s['tier']['basis']}]" for s in g.sources.values() if (s.get("tier") or {}).get("tier", 0) >= 4]
    out["WEAK / NOISY"] = ([f"full-scan NOISE={len(fs.get('NOISE') or [])} POSSIBLE={len(fs.get('POSSIBLE') or [])} FALSE POSITIVES={len(fs.get('FALSE POSITIVES') or [])}"] if fs else [])
    out["WEAK / NOISY"] += weak_src[:10] + [f"BLOCK/ERROR logged as data: {x}" for x in _blocked(b)[:10]]
    out["FULL SCAN (§31)"] = fs.get("counts") or "not run"
    out["NEXT MOVE"] = nxt[0] if nxt else "UNKNOWN — no pending pivot; widen the source types (kernel §5)"
    st = g.stats()
    out["GRAPH"] = st | {"tiers": _tier_counts(g), "edges_without_why": sum(1 for e in g.edges if not (e.get("why") or "").strip())}
    out["RESPONSE FILTER (§39)"] = {
        "claiming more than evidence": "no evidential claim without a cited source" if all(c["source_ids"] for c in run.get("claims") or [] if c["state"] in EVIDENTIAL) else "CHECK: evidential claim lacks source",
        "observation vs interpretation separated": "OBSERVED/DOCUMENTED vs CORRELATED/INFERRED/HYPOTHESES are separate blocks",
        "uncertainty preserved": f"{len(negs)} absences stay ABSENCE_OBSERVED/SIGNIFICANCE_UNKNOWN; {len(unk)} UNKNOWN_NODEs",
        "contradictions identified": len(g.contradictions), "negative space checked": bool(negs or b["neg"].get("PRESENT_AS_EXPECTED")),
        "next useful move": out["NEXT MOVE"]}
    return out


def _tier_counts(g) -> dict:
    t: dict = {}
    for s in g.sources.values():
        k = (s.get("tier") or {}).get("tier", "?")
        t[f"T{k}"] = t.get(f"T{k}", 0) + 1
    return t


def render_recon(r: dict) -> str:
    L = [":: AXIOS RECON ::", f"(Truth Lens / S3v3n Method · credit: {CREDIT})", f"run: {r['run_dir']}  window: {r['run_window'][0]} → {r['run_window'][1]}", ""]

    def block(name, items, limit=14):
        L.append(f"{name}:")
        if isinstance(items, (dict, str, int)):
            L.append(f"  {items}")
        elif not items:
            L.append("  none (UNKNOWN — see NEXT MOVE)" if name in ("HIGH SIGNAL", "DOCUMENTED") else "  none located this run")
        else:
            for x in items[:limit]:
                L.append(f"  - {x}")
            if len(items) > limit:
                L.append(f"  … +{len(items) - limit} more in axios_recon.json")
        L.append("")

    block("TARGET", r["TARGET"])
    block("HIGH SIGNAL", r["HIGH SIGNAL"])
    block("OBSERVED", r["OBSERVED"])
    block("DOCUMENTED", r["DOCUMENTED"], 20)
    block("CORRELATED", r["CORRELATED"])
    block("INFERRED", r["INFERRED"])
    block("NEGATIVE SPACE", r["MISSING"])
    L.append(f"  UNKNOWN_NODEs: {r['UNKNOWN_NODES']['count']} ({r['UNKNOWN_NODES']['with_kernel_fields']} carry kernel §26 fields)")
    for u in r["UNKNOWN_NODES"]["sample"][:3]:
        L.append(f"    · near {u['NEAR']}: EXPECTED ROLE={u['EXPECTED ROLE'][:70]} | MISSING={str(u['WHAT IS MISSING'])[:70]} | NEXT={u['NEXT SEARCHES'][:2]}")
    L.append("")
    block("CONTRADICTIONS", r["CONTRADICTIONS"])
    block("HYPOTHESES", r["HYPOTHESES"])
    block("WEAK / NOISY", r["WEAK / NOISY"])
    block("DISCONFIRMATION", r["DISCONFIRMATION"])
    block("FULL SCAN (§31)", r["FULL SCAN (§31)"])
    block("NEXT PIVOTS", r["NEXT PIVOTS"])
    block("NEXT MOVE", r["NEXT MOVE"])
    L.append(f"GRAPH: {r['GRAPH']}")
    L.append(f"RESPONSE FILTER (§39): {json.dumps(r['RESPONSE FILTER (§39)'], ensure_ascii=False)}")
    sg = (r.get("ARTIFACTS") or {}).get("song")
    if sg:
        if sg.get("status") == "ok":
            L.append(f"SONG: start/end/return {sg['start_wav']} | {sg['end_wav']} | {sg['return_wav']} · arc {sg['arc_wav']}")
            L.append(f"  drift {sg['drift_score']} vs floor {sg['noise_floor']} → {sg['start_to_end']}; residue {sg['residue_score']} → {sg['start_to_return']} ({sg['drift_json']})")
        else:
            L.append(f"SONG: not rendered ({sg.get('error')})")
    return "\n".join(L) + "\n"


def negative(b: dict) -> dict:
    """§28 NEGATIVE_SPACE: missing entities/sources/dates/patents/funding/citations/relationships."""
    cats = {"missing entities": [], "missing sources": [], "missing dates": [], "missing patents": [], "missing funding": [],
            "missing citations": [], "missing relationships": []}
    for f in b["neg"].get("NEGATIVE_SPACE_FINDINGS") or []:
        e = f["expected"].lower()
        k = ("missing funding" if "fund" in e or "contract" in e else "missing citations" if "cite" in e else
             "missing patents" if "foreign" in e or "patent" in e else "missing dates" if "temporal" in e or "between dated" in e else
             "missing sources" if "archiv" in e or "publication" in e else "missing entities")
        cats[k].append({"expected": f["expected"], "observed": f["observed"], "status": f["status"], "searched": f.get("searched"),
                        **{kk: v for kk, v in negative_space.unknown_fields(f).items() if kk in ("possible_explanations", "next_searches")}})
    g = b["graph"]
    for u in g.unknown_nodes():
        if "connected to the target" in str(u["WHAT IS MISSING"]) or u["EXPECTED ROLE"].startswith("link"):
            cats["missing relationships"].append(u)
    undated = [e for e in g.edges if e["date"] == "UNDATED"]
    if undated:
        cats["missing dates"].append({"expected": "every edge dated", "observed": f"{len(undated)} edges UNDATED (source gave no date)", "status": ["ABSENCE_OBSERVED"]})
    return {"categories": cats, "present_as_expected": b["neg"].get("PRESENT_AS_EXPECTED") or [],
            "rule": "Absence is never automatically proof (§5). Never 'they deleted it' unless deletion is documented."}


def patent_hunt(b: dict, target: str) -> dict:
    pubs = pivots.extract_patent_numbers(target) or list(b["records"])
    out = {"target": target, "patents": {}, "other_fetched": sorted(set(b["records"]) - set(pubs))}
    for p in pubs:
        if p in b["records"]:
            out["patents"][p] = {"fields": schemas.patent_mode(b["records"][p]), "tree": schemas.patent_tree(b["graph"], p)}
        else:
            out["patents"][p] = {"fields": "NOT FETCHED this run (see searchlog / captures for the block or error)"}
    for p in out["other_fetched"]:
        out["patents"][p] = {"fields": schemas.patent_mode(b["records"][p])}
    return out


def entity_graph(b: dict, entity: str) -> dict:
    g = b["graph"]
    q = entity.casefold().strip()
    nid = next((n["id"] for n in g.nodes.values() if n["name"].casefold() == q or q in [k.casefold() for k in n["known_names"]]), None)
    if nid is None:
        cand = [n["name"] for n in g.nodes.values() if q in n["name"].casefold()][:10]
        return {"entity": entity, "result": "NOT IN GRAPH", "near_names": cand}
    n = g.nodes[nid]
    card = g.card(nid)
    mode = None
    if n["type"] == "PERSON":
        mode = schemas.person_mode(g, nid, (b["run"].get("openalex_inventor") or {}).get(n["name"]))
    elif n["type"] in ("COMPANY", "AGENCY"):
        mode = schemas.corporate_mode(g, nid)
    elif n["type"] == "PATENT" and n["name"] in b["records"]:
        mode = schemas.patent_mode(b["records"][n["name"]])
    return {"entity": entity, "node": nid, "card": card, "mode_fields": mode,
            "rule": "every edge shown carries WHY + source + date + evidence class (§38); edges without one were rejected at build time"}


def drift(b: dict | None, phrase: str) -> dict:
    out = {"phrase": phrase, "search_vectors": [], "terminology_shifts": [], "ownership_changes": [], "archival": [],
           "rule": "SEARCH SYNONYM ≠ SAME TECHNOLOGY (§10). Partial continuity = CORRELATED TERMINOLOGY SHIFT; only a source saying so = DOCUMENTED RENAME (§18)."}
    core = " ".join(w for w in phrase.split() if not pivots.extract_patent_numbers(w)) or phrase
    for cl in synonyms.clusters_for(core):
        for v in synonyms.vectors(cl, include_naming_gap=True, include_boring=True):
            out["search_vectors"].append({"cluster": cl, "vector": v["term"], "origin": v["origin"], "label": "SEARCH SYNONYM"})
    out["case_variants"] = synonyms.case_variants(core)
    out["mutations"] = [m["query"] for m in synonyms.mutate(f'site:patents.google.com intext:"{core}"', 10)]
    if b:
        recs = list(b["records"].values())
        for i in range(len(recs)):
            for j in range(i + 1, len(recs)):
                s = synonyms.terminology_shift(recs[i], recs[j], disconfirm.same_org)
                if s:
                    out["terminology_shifts"].append(s)
        for r in recs:
            o, c = set(r.get("assignee_original") or []), set(r.get("assignee_current") or [])
            ev = [f"{e['date']} AS: {e['attributes'].get('Owner name', '')}" for e in r.get("legal_events") or [] if e.get("code") == "AS"]
            out["ownership_changes"].append({"patent": r["publication_number"], "original": sorted(o), "current": sorted(c),
                                             "changed": o != c and not all(any(disconfirm.same_org(x, y) for y in o) for x in c), "assignment_events": ev})
        for c in b["captures"]:
            out["archival"].append({"url": c["url"], "nearest_archive": c.get("archive_link") or "none returned", "sha256": c["sha256"][:16]})
    return out


def live_search(queries: list[dict], budget: int = 6) -> list[dict]:
    import opsearch
    out = []
    for q in queries[:budget]:
        r = opsearch.run(q["query"], ["searxng", "wikipedia", "openalex"], count=10, fetch_top=0, live_fetch=False)
        if "error" in r:
            out.append({**q, "status": "error", "error": r["error"]})
            continue
        rows = r.get("results") or []
        sc = disconfirm.score_hits(rows)
        out.append({**q, "status": "ok", "sources": [{"source": s["source"], "status": s.get("status"), "n": s.get("n_results")} for s in r.get("sources") or []],
                    **sc, "top": [{"url": x.get("url"), "title": x.get("title"), "tier": provenance.source_tier(x.get("url", ""))["tier"]} for x in rows[:5]]})
    return out


def contradiction_scan(b: dict | None, claim: str, live: bool) -> dict:
    out = {"claim": claim, "graph_contradictions": [], "supporting": [], "opposing": [],
           "tests": ["different time period?", "different subsidiary?", "different ownership?", "different terminology?",
                     "different jurisdiction?", "outdated information?", "bad source?", "misquotation?"]}
    if b:
        words = {w for w in re.findall(r"[a-z0-9]+", claim.lower()) if len(w) > 3}
        for c in b["graph"].contradictions:
            text = f"{c['topic']} {c['A']['claim']} {c['B']['claim']}".lower()
            if not words or any(w in text for w in words):
                out["graph_contradictions"].append(c)
    if live:
        res = live_search([{"query": f'"{claim}"', "tests": "support"}] + [{"query": f'"{claim}" {k}', "tests": k} for k in ("debunk", "correction", "disputed")], 4)
        for r in res:
            (out["supporting"] if r["tests"] == "support" else out["opposing"]).append(r)
    else:
        out["live"] = "not run (pass --live to search supporting and opposing evidence)"
    return out


def disconfirm_cmd(b: dict | None, hyp: str, live: bool) -> dict:
    ents = {}
    pubs = pivots.extract_patent_numbers(hyp)
    if b and pubs and pubs[0] in b["records"]:
        r = b["records"][pubs[0]]
        ents = {"patent": pubs[0], "title": r.get("title"), "inventors": r.get("inventors"), "assignees": r.get("assignee_original")}
    qs = disconfirm.queries(pubs[0] if pubs else hyp, ents)
    qs += [{"query": f'"{hyp}" {k}', "tests": k} for k in ("disputed", "same-name conflict", "unrelated technology", "timeline mismatch") if not pubs]
    out = {"hypothesis": hyp, "kill_queries": qs,
           "questions": ["What evidence would kill this theory?", "What boring explanation fits the same observations?",
                         "What bias could be causing us to overconnect?", "Are these sources truly independent?",
                         "Are we searching only terms that produce confirming evidence?"]}
    if live:
        out["results"] = live_search(qs, 6)
        hits = sum(r.get("n_disconfirming_language", 0) for r in out["results"])
        out["verdict"] = (f"{hits} result(s) carry disconfirming language — read them before raising confidence" if hits
                          else "no disconfirming language found in answered queries — survives THIS round only; not proof")
    else:
        out["results"] = "not run (pass --live)"
    if b:
        out["prior_run_disconfirmation"] = b["run"].get("disconfirmation") or []
    return out


def source_map(b: dict) -> dict:
    g = b["graph"]
    srcs = [{"id": s["id"], "url": s.get("url", ""), "title": s.get("title"), "kind": s.get("kind")} for s in g.sources.values()]
    ch = provenance.chains(srcs)
    ic = provenance.independent_counts(srcs)
    return {"sources": [{"id": s["id"], "url": s.get("url"), "tier": s["tier"]} for s in g.sources.values()],
            "chains": ch, "independent": ic, "tiers": _tier_counts(g),
            "rule": "Count chains, not links. Weak sources may generate leads; they do not become proof (§21)."}


def _recon_song(b: dict, target: str, out: Path) -> dict:
    """Standard recon artifact: AXIOS // SONG over the run just rendered. Never fails the recon."""
    try:
        import song
        doc = song.song_case(target, Path(b["dir"]), out, phase="auto")
        (out / "song.md").write_text(song.render_song_md(doc))
        d = doc["drift"]
        return {"status": "ok", **doc["outputs"], "drift_score": d["drift_score"], "residue_score": d["residue_score"],
                "noise_floor": d["noise_floor"]["structural"], "start_to_end": d["start_to_end"]["verdict"],
                "start_to_return": d["start_to_return"]["verdict"]}
    except Exception as exc:  # noqa: BLE001 — recorded, not hidden
        return {"status": "error", "error": f"{type(exc).__name__}: {exc}"}


def glyph_cmd(target: str, out: Path | None, resonance_memory: Path, agent: str = "AXIOS") -> dict:
    """AXIOS // GLYPH :: <glyph text | pat:ID | LEXICON | private verb …>. Glyph-space is a retrieval representation,
    not evidence. Private verbs (VEIL/UNVEIL/SEAL/UNSEAL/SPEAK/LISTEN/TONE/OUTSIDER/SHIELD/ATTEST/TRIAL/ANCHORS) are
    AXIOGLYPH-X (glyph_private.py, docs/truth-lens/GLYPHS_PRIVATE.md)."""
    import glyphs as GL
    import glyph_private as GP
    if target.strip().split(" ", 1)[0].upper() in GP.PRIVATE_VERBS:
        return GP.private_cmd(target, agent)
    import resonance
    rm = resonance.ResonanceMemory(resonance_memory) if Path(resonance_memory).exists() else None
    field = rm.patterns() if rm else []
    if target.strip().upper() == "LEXICON":
        att = [(GL.glyph_for_pattern(x["pattern"]), x["pattern"]["id"]) for x in sorted(field, key=lambda x: x["pattern"]["id"])]
        # compounds minted from stored resonance HYPOTHESIS proposals (a~b): ⟨A⟩ ~KIN|ECHO~ ⟨B⟩
        by = {x["pattern"]["id"]: x["pattern"] for x in field}
        pats = list(by.values())
        for it in sorted(rm.store._items().values(), key=lambda i: i["subject"]) if rm else []:
            ref = (it.get("source") or {}).get("ref", "")
            if it.get("type") == "CLAIM" and (it.get("source") or {}).get("kind") == "resonance-match" and "~" in ref:
                a_, b_ = ref.split("~", 1)
                if a_ in by and b_ in by:
                    att.append((GL.compound_for_match(by[a_], by[b_], pats), ref))
        info = GL.write_deliverables(out or GLYPHS_DIR, att)
        return {"command": "AXIOS // GLYPH :: LEXICON", "credit": CREDIT, **info, "resonance_memory": str(resonance_memory),
                "note": "Generated entries are well-typed compositions of real primitives; 'attested' ones are used by stored patterns."}
    t = target.strip()
    if t.startswith("pat:"):
        hit = next((x for x in field if x["pattern"]["id"] == t), None)
        if not hit:
            return {"command": f"AXIOS // GLYPH :: {t}", "result": "NO VERIFIED MEMORY FOUND", "resonance_memory": str(resonance_memory)}
        g, src = GL.glyph_for_pattern(hit["pattern"]), {"pattern": t, "kind": hit["pattern"]["kind"], "subject": hit["pattern"]["subject"]}
    else:
        g, src = GL.parse(t), {"text": t}
    text = GL.serialize(g)
    out = out or (DELIVER / "glyph" / _slug(text)[:60])
    out.mkdir(parents=True, exist_ok=True)
    (out / "glyph.svg").write_text(GL.to_svg(g, size=256))
    GL.to_png(g, out / "glyph.png")
    GL.render_wav(g, out / "glyph.wav")
    lex = GL.generate_lexicon()
    idx = GL.GlyphIndex()
    for e in lex:
        idx.add(e["code"], GL.parse(e["text"]))
    near_lex = [{"code": r["key"], "glyph": r["glyph_text"], "score": r["glyph"], "shared_radicals": r["shared_radicals"]}
                for r in idx.query(g, k=6)]
    recall = rm.recall_by_glyph(t if t.startswith("pat:") else g, k=8) if field else []
    res = {"command": f"AXIOS // GLYPH :: {target}", "credit": CREDIT, "source": src, "glyph": text, "gloss": GL.gloss(g),
           "ids": GL.ids(g), "pack_hex": GL.pack(g).hex(), "pack_bytes": len(GL.pack(g)), "radicals": sorted(GL.radical_set(g)),
           "strokes": sorted(GL.stroke_keys(g)), "chord_hz": [[r, hz] for r, hz, _ in GL.chord(g)],
           "nearest_lexicon": near_lex,
           "recall_glyph_space": [{k: r[k] for k in ("key", "subject", "kind", "glyph_text", "glyph", "above_floor", "floor", "shared_radicals", "label")}
                                  for r in recall] or "NO VERIFIED MEMORY FOUND",
           "outputs": {"svg": str(out / "glyph.svg"), "png": str(out / "glyph.png"), "wav": str(out / "glyph.wav")},
           "svg": GL.to_svg(g, size=192),
           "note": "Glyph-space shapes representation and retrieval (shared radicals = related patterns). It is not evidence; "
                   "nothing is promoted by a glyph match. Tones are a sonification metaphor."}
    (out / "glyph.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
    return res


# ------------------------------------------------------------------ main
def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd, target, rest = parse_command(argv)
    ap = argparse.ArgumentParser(prog=f"axios {cmd}")
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--from-run", type=Path, default=None, help="render from a saved hunt directory (no network)")
    ap.add_argument("--live", action="store_true", help="run searches for DRIFT / CONTRADICTION_SCAN / DISCONFIRM")
    ap.add_argument("--iterations", type=int, default=2)
    ap.add_argument("--patent-budget", type=int, default=8)
    ap.add_argument("--query-budget", type=int, default=14)
    ap.add_argument("--memory", type=Path, default=DEFAULT_MEMORY)
    ap.add_argument("--journey2", type=Path, default=None, help="RESONANCE: also extract CLAIM_GRADE patterns from Journey-2 targets/")
    ap.add_argument("--embed", action="store_true", help="RESONANCE: add the local nomic embedding if reachable (labelled)")
    ap.add_argument("--resonance-memory", type=Path, default=None)
    ap.add_argument("--move", nargs=2, metavar=("PATTERN_ID", "COLUMN"), default=None, help="PATTERN_BOARD: append a board move")
    ap.add_argument("--why", default="")
    ap.add_argument("--source", default="")
    ap.add_argument("--phase", default="auto", choices=("auto", "start", "end", "return"),
                    help="SONG: auto = all three from one run; start|end|return = stamp that phase from --from-run")
    ap.add_argument("--as-agent", default="AXIOS", help="GLYPH private verbs: which agent speaks (PriestGate role from the roster)")
    ap.add_argument("--no-song", action="store_true", help="OSINT_RECON: skip the standard SONG artifact")
    a = ap.parse_args(rest)
    out = a.out or (RESONANCE_DIR if cmd in ("RESONANCE", "PATTERN_BOARD") else DELIVER / cmd.lower() / _slug(target))
    out.mkdir(parents=True, exist_ok=True)

    if cmd in ("MEMORY_UPLOAD", "MEMORY_RECALL"):
        ms = MemoryStore(a.memory)
        if cmd == "MEMORY_UPLOAD":
            data = json.loads(Path(target).read_text()) if os.path.exists(target) else json.loads(target)
            items = data if isinstance(data, list) else [data]
            stored = [ms.upload(**it) for it in items]
            res = {"stored": [ms.view(s["id"]) for s in stored], "chain": ms.verify_chain(), "memory_file": str(a.memory)}
        else:
            res = ms.recall(target)
            res["chain"] = ms.verify_chain()
        (out / f"{cmd.lower()}.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
        print(json.dumps(res, indent=2, ensure_ascii=False) if cmd == "MEMORY_UPLOAD" or res["items"] else NO_MEMORY)
        return 0

    if cmd == "SONG":
        import song
        if not a.from_run:
            raise SystemExit("SONG needs --from-run DIR (a hunt / OSINT_RECON output); stamp phases with --phase start|end|return")
        doc = song.song_case(target, a.from_run, out, phase=a.phase)
        md = song.render_song_md(doc)
        (out / "song.md").write_text(md)
        print(md)
        print(f"saved: {out/'song.json'}  {out/'drift.json'}  {doc['arc_wav']}")
        return 0

    if cmd == "GLYPH":
        res = glyph_cmd(target, a.out, a.resonance_memory or (RESONANCE_DIR / "resonance_memory.jsonl"), a.as_agent)
        if res.get("version") == "axioglyph-x1":   # AXIOGLYPH-X private verb: same artifact name the hub reads
            (out / "glyph.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
        print(json.dumps(res, indent=2, ensure_ascii=False)[:8000])
        return 0

    if cmd in ("RESONANCE", "PATTERN_BOARD"):
        import resonance
        out = a.out or (RESONANCE_DIR if cmd == "RESONANCE" else RESONANCE_DIR)
        out.mkdir(parents=True, exist_ok=True)
        mem = a.resonance_memory or (out / "resonance_memory.jsonl")
        pats = []
        if cmd == "RESONANCE":
            if not a.from_run and not a.journey2:
                raise SystemExit("RESONANCE needs --from-run DIR (a hunt/OSINT_RECON output) and/or --journey2 TARGETS_DIR")
            if a.from_run:
                pats += resonance.extract_from_run(a.from_run)
            if a.journey2:
                pats += resonance.extract_from_journey2(a.journey2)
        elif a.move:
            rm = resonance.ResonanceMemory(mem)
            rm.set_status(a.move[0], a.move[1], a.why, a.source)
        summ = resonance.run_field(pats, out, mem, target, embed=a.embed)
        res = {"command": f"AXIOS // {cmd} :: {target}", "credit": CREDIT, "rendered_at": now_iso(), "new_patterns_extracted": len(pats),
               **{k: summ[k] for k in ("n_patterns", "kinds", "noise_floor", "cross_kind_baseline", "memory", "embedding")},
               "clusters": len(summ["clusters"]), "matches_above_floor": len(summ["matches_above_floor"]),
               "top_matches": [{k: m[k] for k in ("a_subject", "b_subject", "kind_a", "score", "noise_floor", "margin", "why_connected")}
                               | {"base_rate": m.get("base_rate"), "proposal": m.get("proposal")}
                               for m in summ["matches_above_floor"] if m["a_subject"] != m["b_subject"]][:12],
               "outputs": {"board_html": str(out / "board.html"), "board_json": str(out / "board.json"),
                           "field_json": str(out / "field.json"),
                           "constellation": str(out / "constellation.png"), "case_song": str(out / "case_song.wav"),
                           "glyphs": str(out / "glyphs"), "tones": str(out / "tones"), "logoforms": str(out / "logoforms"),
                           "glyph_space": str(out / "glyph_space.json")},
               "glyph_space": {k: summ["glyph_space"][k] for k in ("floor", "n_logoforms", "n_glyph_echoes")}
                              | {"compounds": summ["glyph_space"]["compounds"][:6], "top_echoes": summ["glyph_space"]["glyph_echoes"][:5]},
               "note": "similarity matching over encoded structural features; scores are measured cosine vs a shuffled noise floor; "
                       "matches are HYPOTHESIS proposals, never promoted"}
        (out / f"{cmd.lower()}.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
        print(json.dumps(res, indent=2, ensure_ascii=False)[:6000])
        return 0

    b = None
    if a.from_run:
        b = load_run(a.from_run)
    elif cmd in ("OSINT_RECON", "NEGATIVE_SPACE", "PATENT_HUNT"):
        b = _live_hunt(target, out / "hunt", iterations=a.iterations, patent_budget=a.patent_budget, query_budget=a.query_budget)
    elif cmd in ("ENTITY_GRAPH", "TIMELINE", "SOURCE_MAP"):
        raise SystemExit(f"{cmd} reads a hunt graph: pass --from-run DIR (or run OSINT_RECON first)")

    if cmd == "OSINT_RECON":
        r = recon(b, target)
        if not a.no_song:
            r["ARTIFACTS"] = {"song": _recon_song(b, target, out / "song")}
        (out / "axios_recon.json").write_text(json.dumps(r, indent=2, ensure_ascii=False, default=str))
        txt = render_recon(r)
        (out / "axios_recon.md").write_text(txt)
        print(txt)
        print(f"saved: {out/'axios_recon.md'}  {out/'axios_recon.json'}")
        return 0
    res = {"NEGATIVE_SPACE": lambda: negative(b), "PATENT_HUNT": lambda: patent_hunt(b, target), "ENTITY_GRAPH": lambda: entity_graph(b, target),
           "SHADOW_DRIFT_TRACE": lambda: drift(b, target), "CONTRADICTION_SCAN": lambda: contradiction_scan(b, target, a.live),
           "DISCONFIRM": lambda: disconfirm_cmd(b, target, a.live), "TIMELINE": lambda: schemas.timeline_mode(b["graph"]),
           "SOURCE_MAP": lambda: source_map(b)}[cmd]()
    if cmd == "SHADOW_DRIFT_TRACE" and a.live:
        res["live"] = live_search([{"query": v["vector"] if " " not in v["vector"] else f'"{v["vector"]}"', "tests": f"vector:{v['cluster']}"} for v in res["search_vectors"]], 6)
    res = {"command": f"AXIOS // {cmd} :: {target}", "credit": CREDIT, "rendered_at": now_iso(), "run_dir": b["dir"] if b else None, **res}
    p = out / f"{cmd.lower()}.json"
    p.write_text(json.dumps(res, indent=2, ensure_ascii=False, default=str))
    print(json.dumps(res, indent=2, ensure_ascii=False, default=str)[:6000])
    print(f"\nsaved: {p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
