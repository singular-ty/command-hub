"""The S3v3n search loop (Method §32) with --deeper (§33), --full-scan (§34), --absence (§24),
§35 output and §36 uncertainty kept separate.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Rules carried from the method: graph first, story second (§28); edges need a why,
source, date and evidence class (§41); unknowns are UNKNOWN NODES (§02); absence is
data, not proof (§25); try to kill the theory (§19). Nothing here asserts a finding
that a fetched source does not state.
"""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Callable, Optional

import capture as cap
import disconfirm
import negative_space
import pivots
import provenance
import synonyms
from evidence import Claim, grade, now_iso
from graph import EntityGraph
from metrics import canonicalize_url
from searchlog import SearchLog

STAGES = ["DEFINE THE TARGET", "STRIP ASSUMPTIONS", "LIST KNOWN FACTS", "LIST CLAIMS", "BUILD SYNONYM TREE", "RUN BROAD SEARCH",
          "RUN OPERATOR SEARCH", "EXTRACT PEOPLE", "EXTRACT COMPANIES", "EXTRACT PATENTS", "EXTRACT MATERIALS", "EXTRACT PROGRAMS",
          "FOLLOW CITATIONS", "FOLLOW OWNERSHIP", "FOLLOW FUNDING", "FOLLOW TIME", "MAP CONTRADICTIONS", "MAP NEGATIVE SPACE",
          "GENERATE HYPOTHESES", "SEARCH FOR DISPROOF", "GRADE EVIDENCE", "REPEAT"]


_CORP = re.compile(r"\b(inc|ltd|llc|l\.l\.c|corp|corporation|company|gmbh|ag|sa|s\.a|co|plc|kk|bv|univ\w*|institut\w*|labs?|laborator\w*|technolog\w*|systems|group|holdings?)\b\.?", re.I)


def _assignee_type(name: str) -> str:
    if pivots.is_agency(name):
        return "AGENCY"
    return "COMPANY" if _CORP.search(name) else "PERSON"


def _growth(before: dict, after: dict) -> dict:
    """§33 growth. UNKNOWN NODES (holes we marked) do not count as going deeper."""
    gr = EntityGraph.growth(before, after)
    real_nodes = [n for n in gr["nodes"] if not str(n).startswith("unknown:")]
    gr["deeper"] = bool(real_nodes or gr["edges"] or gr["sources"])
    gr["unknown_nodes"] = [n for n in gr["nodes"] if str(n).startswith("unknown:")]
    gr["nodes"] = real_nodes
    return gr


class Hunt:
    def __init__(self, target: str, outdir: Path, *, egress: Optional[dict] = None, search_fn: Optional[Callable] = None,
                 patent_fn: Optional[Callable] = None, money_fns: Optional[dict] = None, cache_fn: Optional[Callable] = None,
                 patent_budget: int = 8, query_budget: int = 14, verbose: bool = True) -> None:
        self.target = " ".join(target.split())
        self.outdir = Path(outdir)
        self.outdir.mkdir(parents=True, exist_ok=True)
        self.egress = egress
        self.search_fn = search_fn
        self.patent_fn = patent_fn
        self.money_fns = money_fns or {}
        self.cache_fn = cache_fn
        self.patent_budget = patent_budget
        self.query_budget = query_budget
        self.verbose = verbose
        prev = self.outdir / "graph.json"
        self.prior_keys = None
        if prev.exists():
            self.prior_keys = EntityGraph.from_dict(json.loads(prev.read_text())).snapshot_keys()
        self.g = EntityGraph()
        self.log = SearchLog(self.outdir / "searchlog.jsonl")
        self.records: dict[str, dict] = {}
        self.captures: list[dict] = []
        self.search_results: list[dict] = []   # every result we saw, for --full-scan
        self.rejected_results: list[dict] = []
        self.claims: list[Claim] = []
        self.stage_log: list[dict] = []
        self.money: list[dict] = []
        self.disconfirmation: list[dict] = []
        self.pending_pivots: list[dict] = []
        self.done_pivots: list[dict] = []
        self.iterations: list[dict] = []
        self.queries_used = 0
        self.patents_used = 0
        self.wayback: dict[str, dict] = {}
        self.inventor_other: dict[str, list[str]] = {}
        self.inventor_searched: list[str] = []
        self.openalex_inventor: dict[str, int] = {}

    # ------------------------------------------------------------------ helpers
    def say(self, msg: str) -> None:
        if self.verbose:
            print(msg, flush=True)

    def stage(self, it: int, name: str, detail: str) -> None:
        self.stage_log.append({"iteration": it, "stage": name, "detail": detail, "ts": now_iso()})
        self.say(f"  [{it}] {name}: {detail}")

    def _search(self, query: str, sources: list[str], purpose: str) -> Optional[dict]:
        if self.queries_used >= self.query_budget:
            return None
        if self.log.is_dead(query, "opsearch"):
            self.log.log(query, "opsearch", "skipped", 0, [], note=f"REPEAT DEAD END: skipped ({purpose})")
            return None
        self.queries_used += 1
        res = self.search_fn(query, sources)
        rows = res.get("results") or []
        for r in rows:
            r = dict(r, _query=query, _purpose=purpose)
            self.search_results.append(r)
        for r in res.get("rejected") or []:
            self.rejected_results.append(dict(r, _query=query, _purpose=purpose))
        answered = [s["source"] for s in res.get("sources") or [] if s.get("status") == "ok"]
        blocked = [s["source"] for s in res.get("sources") or [] if s.get("status") == "blocked"]
        pats = sorted({p for r in rows for p in pivots.extract_patent_numbers(r.get("url", "") + " " + r.get("title", ""))})
        useful = [f"patent:{p.lower()}" for p in pats if f"patent:{p.lower()}" in self.g.nodes]
        self.log.log(query, "opsearch", "ok" if answered else ("blocked" if blocked else "error"), len(rows), useful + pats[:5],
                     note=f"{purpose}; answered={answered}; blocked={blocked}")
        res["_patent_numbers"] = pats
        return res

    def _patent(self, pub: str, why: str) -> Optional[dict]:
        if pub in self.records:
            return self.records[pub]
        if self.patents_used >= self.patent_budget:
            self.pending_pivots.append({"kind": "patent_fetch", "query": pub, "reason": why + " (budget reached)"})
            return None
        self.patents_used += 1
        got = self.patent_fn(pub)
        self.log.log(f"patent:{pub}", "google_patents", got.get("status", "error"), 1 if got.get("record") else 0,
                     [f"patent:{pub.lower()}"] if got.get("record") else [], note=f"{why}; via={got.get('via')}; {got.get('reason', '')}")
        if not got.get("record"):
            return None
        rec = got["record"]
        wb = self.cache_fn(got["url"]) if self.cache_fn else None
        if wb is not None:
            self.wayback[pub] = wb
        c = cap.capture(got["url"], got.get("html") or "", self.outdir, title=rec.get("title", ""), publisher="Google Patents",
                        notes=f"fetched {got.get('via')}", wayback=wb)
        self.captures.append(c)
        sid = "src:" + c["sha256"][:12]
        self.g.add_source(sid, got["url"], rec.get("title", ""), provenance.PRIMARY, "patent", c["date_accessed"])
        rec["_source_id"] = sid
        rec["_via"] = got.get("via")
        self.records[pub] = rec
        self._ingest_patent(rec, sid)
        return rec

    # ------------------------------------------------------------------ graph ingest of one primary record
    def _ingest_patent(self, rec: dict, sid: str) -> None:
        g = self.g
        pub = rec["publication_number"]
        lapse = next((e for e in rec.get("legal_events") or [] if e.get("code") == "FP"), None)
        pn = g.add_entity("PATENT", pub, source_id=sid, state="DOCUMENTED",
                          dates={"priority": rec.get("priority_date"), "filed": rec.get("filing_date"), "published": rec.get("publication_date"),
                                 "lapsed_event": (lapse or {}).get("date")},
                          attrs={"title": rec.get("title"), "application_number": rec.get("application_number"), "legal_status": rec.get("legal_status"),
                                 "cpc": rec.get("cpc"), "non_patent_citations": [n["text"] for n in rec.get("non_patent_citations") or []],
                                 "fetched_via": rec.get("_via")})
        d = rec.get("filing_date") or rec.get("publication_date") or "UNDATED"
        for inv in rec.get("inventors") or []:
            p = g.add_entity("PERSON", inv, source_id=sid)
            g.try_edge(p, pn, "inventor_of", why=f"{pub} page lists {inv} as inventor", source_id=sid, date=d, evidence_class="DOCUMENTED")
        names = list(dict.fromkeys((rec.get("assignee_original") or []) + (rec.get("assignee_current") or [])))
        for a in names:
            typ = "AGENCY" if pivots.is_agency(a) else "COMPANY"
            an = g.add_entity(typ, a, source_id=sid)
            rel = "original_assignee" if a in (rec.get("assignee_original") or []) else "current_assignee"
            g.try_edge(pn, an, rel, why=f"{pub} page lists {a} as {rel.replace('_', ' ')}", source_id=sid, date=d, evidence_class="DOCUMENTED")
        for ev in rec.get("legal_events") or []:
            if ev.get("code") == "AS":
                owner = ev["attributes"].get("Owner name", "")
                if owner:
                    an = g.add_entity("AGENCY" if pivots.is_agency(owner) else "COMPANY", owner, source_id=sid)
                    g.try_edge(pn, an, "assignment_recorded", why=f"legal event AS on {ev['date']}: {ev['attributes'].get('Free format text', '')[:120]}",
                               source_id=sid, date=ev["date"], evidence_class="DOCUMENTED")
        for c in rec.get("cpc") or []:
            tn = g.add_entity("TECHNOLOGY", f"CPC {c}", source_id=sid)
            g.try_edge(pn, tn, "classified_as", why=f"{pub} page lists CPC {c}", source_id=sid, date=rec.get("publication_date") or d, evidence_class="DOCUMENTED")
        for rel, rows in (("cited_by", rec.get("cited_by")), ("cited_by_family", rec.get("cited_by_family")), ("cites", rec.get("cited_patents")),
                          ("cites_family", rec.get("family_to_family_cited"))):
            for r in rows or []:
                on = g.add_entity("PATENT", r["publication_number"], source_id=sid, state="DOCUMENTED",
                                  dates={"priority": r.get("priority_date"), "published": r.get("publication_date")}, attrs={"title": r.get("title")})
                why = f"{pub} page '{rel.replace('_', ' ')}' table lists {r['publication_number']}" + (" (examiner cited)" if r.get("examiner_cited") else "")
                if rel.startswith("cited_by"):
                    g.try_edge(on, pn, "cites" if rel == "cited_by" else "family_cites", why=why, source_id=sid, date=r.get("publication_date") or "UNDATED", evidence_class="DOCUMENTED")
                else:
                    g.try_edge(pn, on, "cites" if rel == "cites" else "family_cites", why=why, source_id=sid, date=rec.get("publication_date") or "UNDATED", evidence_class="DOCUMENTED")
                if r.get("assignee"):
                    an = g.add_entity(_assignee_type(r["assignee"]), r["assignee"], source_id=sid,
                                      attrs={"type_basis": "name pattern (no corporate/agency marker → PERSON)"})
                    g.try_edge(on, an, "original_assignee", why=f"{pub} citation table lists {r['assignee']} as assignee of {r['publication_number']}", source_id=sid, date=r.get("publication_date") or "UNDATED", evidence_class="DOCUMENTED")
        for f in rec.get("family") or []:
            if f["publication_number"] and f["publication_number"] != pub:
                fn = g.add_entity("PATENT", f["publication_number"], source_id=sid, dates={"published": f.get("publication_date")})
                g.try_edge(pn, fn, "family_member", why=f"{pub} page family table lists {f['publication_number']}", source_id=sid, date=f.get("publication_date") or "UNDATED", evidence_class="DOCUMENTED")
        # Self-citation check (CORRELATED, not causal): NPL authored by an inventor.
        for inv in rec.get("inventors") or []:
            last = inv.split()[-1]
            own = [n["text"] for n in rec.get("non_patent_citations") or [] if n["text"].lower().startswith(last.lower() + ",")]
            if own:
                g.nodes[pn]["attrs"]["inventor_self_citations"] = own
        mats = pivots.extract_materials(rec.get("_text") or "")
        for m in mats:
            pivots.material_chain(g, m["material"], pn, sid, rec.get("publication_date") or d, m["mentions"])
        # Contradiction: anticipated expiration vs recorded lapse (§15)
        m = re.search(r"expires (\d{4}-\d{2}-\d{2})", rec.get("legal_status") or "")
        if m and lapse:
            eff = lapse["attributes"].get("Effective date", "")
            eff_iso = f"{eff[:4]}-{eff[4:6]}-{eff[6:8]}" if len(eff) == 8 else eff
            if eff_iso and eff_iso < m.group(1):
                g.add_contradiction(
                    {"claim": f"{pub} expires {m.group(1)}", "source": sid, "date": rec.get("publication_date"), "evidence": f"legal status field: '{rec.get('legal_status')}'", "assumptions": "expiry = anticipated statutory term"},
                    {"claim": f"{pub} lapsed (effective {eff_iso})", "source": sid, "date": lapse["date"], "evidence": f"legal event FP '{lapse['title']}'", "assumptions": "lapse = actual end of rights"},
                    topic=f"{pub} end-of-term date",
                )
                g.contradictions[-1]["leading_resolution"] = "Different definitions? (anticipated expiration vs actual lapse for non-payment) — both stated by the same primary page; UNRESOLVED until USPTO record checked"

    # ------------------------------------------------------------------ the loop
    def run(self, iterations: int = 2, full_scan: bool = False, absence: bool = False, deeper: bool = False) -> dict:
        pubs = pivots.extract_patent_numbers(self.target)
        core = " ".join(w for w in self.target.split() if not pivots.extract_patent_numbers(w))
        started = now_iso()
        for it in range(1, iterations + 1):
            before = self.g.snapshot_keys()
            if it == 1:
                self.stage(it, "DEFINE THE TARGET", f"patent ids={pubs}; descriptive terms={core!r}")
                self.stage(it, "STRIP ASSUMPTIONS", "the descriptive terms are treated as UNVERIFIED claims until a primary source states them")
                for term_claim in ([f"'{core}' describes {p}" for p in pubs] if core else []):
                    self.claims.append(Claim(id=f"claim:{len(self.claims)+1}", text=term_claim, state="UNVERIFIED"))
                for p in pubs:
                    self._patent(p, "target")
                self.stage(it, "LIST KNOWN FACTS", f"{len(self.records)} primary record(s) fetched")
                for p in pubs:
                    rec = self.records.get(p)
                    if rec and core:
                        t = " ".join(core.lower().split())
                        hit = t in (rec.get("title", "") + " " + rec.get("abstract", "")).lower() or all(w in rec.get("_text", "").lower() for w in t.split())
                        cl = self.claims[0]
                        if hit:
                            cl.set_state("DOCUMENTED", f"{p} title/abstract/text contains every term of '{core}'", confidence=5,
                                         new_source_ids=[rec["_source_id"]])
                tree = synonyms.tree(core or self.target)
                self.synonym_tree = tree
                self.stage(it, "BUILD SYNONYM TREE", f"clusters={list(tree)}")
                if core:
                    self._search(core, ["searxng", "wikipedia", "openalex"], "broad search")
                self.stage(it, "RUN BROAD SEARCH", f"query={core!r}")
                base = f'site:patents.google.com intext:"{core}"' if core else None
                self.op_variants = [base] + [v["query"] for v in synonyms.mutate(base, 10)] if base else []
            # Operator search (2 variants per iteration; §05 mutate)
            batch = self.op_variants[(it - 1) * 2 : (it - 1) * 2 + 2] if self.op_variants else []
            new_pats = []
            for q in batch:
                r = self._search(q, ["searxng"], "operator search / mutation")
                if r:
                    new_pats += r["_patent_numbers"]
            self.stage(it, "RUN OPERATOR SEARCH", f"{batch} → patent ids seen: {sorted(set(new_pats))[:10]}")
            self.stage(it, "EXTRACT PEOPLE", str([n["name"] for n in self.g.nodes.values() if n["type"] == "PERSON"]))
            self.stage(it, "EXTRACT COMPANIES", str([n["name"] for n in self.g.nodes.values() if n["type"] in {"COMPANY", "AGENCY"}]))
            self.stage(it, "EXTRACT PATENTS", f"{sum(1 for n in self.g.nodes.values() if n['type'] == 'PATENT')} patent nodes")
            self.stage(it, "EXTRACT MATERIALS", str([n["name"] for n in self.g.nodes.values() if n["type"] == "MATERIAL"]))
            self.stage(it, "EXTRACT PROGRAMS", str([n["name"] for n in self.g.nodes.values() if n["type"] == "PROGRAM"]) + " (no program name stated by a fetched source → none created)")
            if it >= 2:
                # §07/§23: follow citations, family, inventor trail.
                for rec in list(self.records.values()):
                    for pv in pivots.plan(rec):
                        if pv not in self.pending_pivots and pv not in self.done_pivots:
                            self.pending_pivots.append(pv)
                for inv in sorted({n["name"] for n in self.g.nodes.values() if n["type"] == "PERSON" and any(e["relation"] == "inventor_of" for e in self.g.edges if e["from"] == n["id"])}):
                    q = f'"{inv}" site:patents.google.com'
                    self.inventor_searched.append(q)
                    r = self._search(q, ["searxng"], "§22 inventor pivot")
                    if r and any(s.get("status") == "ok" for s in r.get("sources") or []):
                        others = [p for p in r["_patent_numbers"] if p not in pubs]
                        self.inventor_other[inv] = others
                        for p in others[:3]:
                            self._patent(p, f"§22 inventor pivot ({inv})")
                    r2 = self._search(inv, ["openalex"], "§08 inventor publications")
                    if r2 is not None and any(s["source"] == "openalex" and s.get("status") == "ok" for s in r2.get("sources") or []):
                        self.openalex_inventor[inv] = sum(s.get("n_results") or 0 for s in r2.get("sources") or [] if s["source"] == "openalex" and s.get("status") == "ok")
                for kind in ("citation_fwd", "family"):
                    for pv in [p for p in self.pending_pivots if p["kind"] == kind]:
                        self._patent(pv["query"], pv["reason"])
                        self.pending_pivots.remove(pv)
                        self.done_pivots.append(pv)
                for pub in [n["name"] for n in self.g.nodes.values() if n["type"] == "PATENT" and any(e["relation"] == "family_cites" and e["from"] == n["id"] for e in self.g.edges)]:
                    self._patent(pub, "§23 family-to-family citing patent")
                self.stage(it, "FOLLOW CITATIONS", f"patent pages fetched so far: {sorted(self.records)}")
            else:
                self.stage(it, "FOLLOW CITATIONS", "queued for iteration 2 (graph first)")
            own = []
            for rec in self.records.values():
                o, c = set(rec.get("assignee_original") or []), set(rec.get("assignee_current") or [])
                own.append(f"{rec['publication_number']}: original={sorted(o)} current={sorted(c)} {'(changed)' if o != c else '(unchanged)'}")
            self.stage(it, "FOLLOW OWNERSHIP", "; ".join(own))
            if it == 1:
                for kw in ([core] if core else []) + [self.records[p]["title"] for p in pubs if p in self.records]:
                    if "usaspending" in self.money_fns:
                        r = self.money_fns["usaspending"]([kw])
                        self.money.append(r)
                        self.log.log(f"usaspending:{kw}", "usaspending", r["status"], len(r.get("results") or []), [], note=r.get("reason", ""))
                if "sbir" in self.money_fns and core:
                    r = self.money_fns["sbir"](core)
                    self.money.append(r)
                    self.log.log(f"sbir:{core}", "sbir", r["status"], len(r.get("results") or []), [], note=r.get("reason", ""))
                if "sec_edgar_fts" in self.money_fns and core:
                    r = self.money_fns["sec_edgar_fts"](f'"{core}"')
                    self.money.append(r)
                    self.log.log(f"sec_fts:{core}", "sec_edgar_fts", r["status"], len(r.get("results") or []), [], note=r.get("reason", ""))
                for r in self.money:
                    for a in r.get("results") or []:
                        if r["source"] == "usaspending" and a.get("Award ID"):
                            sid = "src:usaspending:" + str(a.get("generated_internal_id") or a["Award ID"])
                            self.g.add_source(sid, f"https://www.usaspending.gov/award/{a.get('generated_internal_id', '')}", a.get("Description", "")[:120], provenance.PRIMARY, "contract")
                            cn = self.g.add_entity("CONTRACT", a["Award ID"], source_id=sid, dates={"start": a.get("Start Date")}, attrs={"amount": a.get("Award Amount"), "recipient": a.get("Recipient Name"), "agency": a.get("Awarding Agency")})
                            self.g.add_unknown(cn, f"Is award {a['Award ID']} connected to the target? (keyword match only — no edge until a source links them)",
                                               expected_role="link between this award and the target", why_expected="award matched the target's keywords",
                                               what_missing="any source naming both the award and the target", searches_run=[f"usaspending:{r.get('query')}"],
                                               possible_explanations=["keyword coincidence", "unrelated work with shared vocabulary"],
                                               next_searches=[f"award {a['Award ID']} description / modifications on USAspending", "FPDS record for the award"])
            self.stage(it, "FOLLOW FUNDING", "; ".join(f"{r['source']}:{r['status']}:{len(r.get('results') or [])}" for r in self.money))
            self.stage(it, "FOLLOW TIME", f"{len(self.g.timeline())} dated items")
            self.stage(it, "MAP CONTRADICTIONS", f"{len(self.g.contradictions)} open")
            ns = []
            for p, rec in self.records.items():
                ctx = {"wayback": self.wayback.get(p), "searched": [l["query"] for l in self.log.entries()][-30:]}
                if p in pubs:
                    us = [r for r in self.money if r["source"] == "usaspending" and r.get("status") == "ok"]
                    if us:
                        ctx["usaspending"] = us
                    inv = (rec.get("inventors") or [None])[0]
                    if it >= 2 and inv and inv in self.inventor_other:
                        ctx["inventor_other_patents"] = self.inventor_other[inv]
                        ctx["inventor_searched"] = self.inventor_searched
                        if inv in self.openalex_inventor:
                            ctx["inventor_papers"] = self.openalex_inventor[inv]
                if "wayback" not in ctx or ctx["wayback"] is None:
                    ctx.pop("wayback", None)
                ns += negative_space.patent_expectations(rec, ctx)
            self.negative = negative_space.split(ns)
            for f in self.negative["NEGATIVE_SPACE_FINDINGS"]:
                ent = f.get("entity")
                if ent and f"patent:{ent.lower()}" in self.g.nodes:
                    self.g.add_unknown(f"patent:{ent.lower()}", f"EXPECTED: {f['expected']} OBSERVED: {f['observed']}", side="negative_space",
                                       **negative_space.unknown_fields(f))
            self.stage(it, "MAP NEGATIVE SPACE", f"{len(self.negative['NEGATIVE_SPACE_FINDINGS'])} absences, {len(self.negative['PRESENT_AS_EXPECTED'])} present")
            self.hypotheses = self._hypotheses(pubs)
            self.stage(it, "GENERATE HYPOTHESES", f"{len(self.hypotheses)}")
            ents = {}
            if pubs and pubs[0] in self.records:
                r0 = self.records[pubs[0]]
                ents = {"patent": pubs[0], "title": r0.get("title"), "inventors": r0.get("inventors"), "assignees": r0.get("assignee_original")}
            dq = disconfirm.queries(pubs[0] if pubs else self.target, ents)
            done_q = {d["query"] for d in self.disconfirmation}
            for item in [q for q in dq if q["query"] not in done_q][:3]:
                r = self._search(item["query"], ["searxng", "wikipedia"], f"§19 disconfirm: {item['tests']}")
                if r is None:
                    continue
                sc = disconfirm.score_hits(r.get("results") or [])
                self.disconfirmation.append({**item, **sc, "answered": [s["source"] for s in r.get("sources") or [] if s.get("status") == "ok"]})
            self.stage(it, "SEARCH FOR DISPROOF", f"{len(self.disconfirmation)} kill queries run")
            self._grade()
            self.stage(it, "GRADE EVIDENCE", f"{len(self.claims)} claims graded")
            after = self.g.snapshot_keys()
            gr = _growth(before, after)
            self.iterations.append({"iteration": it, "growth": {k: len(v) for k, v in gr.items() if k != "deeper"}, "deeper": gr["deeper"], "new": {k: v[:40] for k, v in gr.items() if k != "deeper"}})
            self.stage(it, "REPEAT", f"graph growth this pass: {self.iterations[-1]['growth']} → {'DEEPER' if gr['deeper'] else 'NOT DEEPER'}")
        result = {"target": self.target, "started_at": started, "finished_at": now_iso(), "iterations": self.iterations}
        if deeper and self.prior_keys is not None:
            gr = _growth(self.prior_keys, self.g.snapshot_keys())
            result["deeper_vs_previous_run"] = {"growth": {k: len(v) for k, v in gr.items() if k != "deeper"}, "verdict": "DEEPER" if gr["deeper"] else "NOT DEEPER"}
        elif deeper:
            result["deeper_vs_previous_run"] = {"verdict": "FIRST RUN — no previous graph.json to compare"}
        if full_scan:
            result["full_scan"] = self.full_scan_clusters(core)
        self.result = result
        self.save(absence=absence)
        return result

    # ------------------------------------------------------------------ analysis
    def _hypotheses(self, pubs: list[str]) -> list[dict]:
        hs = []
        for p in pubs:
            rec = self.records.get(p)
            if not rec:
                continue
            inv = (rec.get("inventors") or ["?"])[0]
            same_assignee = [q for q, r in self.records.items() if q != p and inv in (r.get("inventors") or [])
                             and any(disconfirm.same_org(x, y) for x in r.get("assignee_original") or [] for y in rec.get("assignee_original") or [])]
            hs.append({"id": "H1", "text": f"{p} is one of several related filings by {inv} at the same assignee.",
                       "test": "inventor pivot → other patents with same inventor AND same assignee",
                       "result": f"{len(same_assignee)} located: {same_assignee}" if inv in self.inventor_other else "NOT YET TESTED (inventor search not answered)",
                       "state": "CORRELATED" if same_assignee else ("HYPOTHESIS" if inv not in self.inventor_other else "UNVERIFIED")})
            us = [r for r in self.money if r["source"] == "usaspending"]
            n = sum(len(r.get("results") or []) for r in us)
            hs.append({"id": "H2", "text": f"Work behind {p} left a contract/grant trace matching its terms.", "test": "USAspending keyword search (FY2008+)",
                       "result": f"{n} awards matched" if us else "NOT YET TESTED", "state": "HYPOTHESIS" if not us else ("CORRELATED" if n else "UNVERIFIED")})
            countries = {c.get("country") for c in rec.get("country_status") or []}
            hs.append({"id": "H3", "text": f"{p} was extended to foreign jurisdictions.", "test": "family / countryStatus table",
                       "result": f"countries={sorted(countries)}", "state": "DISPROVEN" if countries == {"US"} else "SOURCE_BACKED",
                       "note": "DISPROVEN only for the family table as published on the fetched page (accessed this run)."})
            lapsed = any(e.get("code") == "FP" for e in rec.get("legal_events") or [])
            hs.append({"id": "H4", "text": f"Rights in {p} are still maintained.", "test": "legal events", "result": "lapse event FP present" if lapsed else "no lapse event",
                       "state": "DISPROVEN" if lapsed else "SOURCE_BACKED"})
        return hs

    def _grade(self) -> None:
        for c in self.claims:
            srcs = [self.g.sources[s] for s in c.source_ids if s in self.g.sources]
            ic = provenance.independent_counts([{"id": s["id"], "url": s["url"], "title": s.get("title"), "kind": s.get("kind")} for s in srcs])
            conf = grade(ic[provenance.PRIMARY], ic[provenance.STRONG_SECONDARY], ic[provenance.WEAKER], primary_states_directly=c.state == "DOCUMENTED")
            if conf != c.confidence:
                c.set_state(c.state, f"re-graded from provenance: {ic['independent_chains']} independent chain(s)", confidence=conf)

    def full_scan_clusters(self, core: str) -> dict:
        """§34: HIGH SIGNAL / RELATED / POSSIBLE / NOISE / FALSE POSITIVES. Rules are explicit per item."""
        words = [w for w in re.findall(r"[a-z0-9]+", core.lower()) if len(w) > 3]
        target_nodes = {n["id"] for n in self.g.nodes.values()}
        out = {"HIGH SIGNAL": [], "RELATED": [], "POSSIBLE": [], "NOISE": [], "FALSE POSITIVES": []}
        seen = set()
        for r in self.rejected_results:
            cu = canonicalize_url(r.get("url", ""))
            if cu in seen:
                continue
            seen.add(cu)
            out["FALSE POSITIVES"].append({"url": r.get("url"), "title": r.get("title"), "why": f"operator check failed: {[k for k, v in (r.get('operator_states') or {}).items() if v == 'fail']}", "query": r["_query"]})
        for r in self.search_results:
            cu = canonicalize_url(r.get("url", ""))
            if cu in seen:
                continue
            seen.add(cu)
            text = f"{r.get('title', '')} {r.get('snippet', '')} {r.get('url', '')}".lower()
            pats = pivots.extract_patent_numbers(r.get("url", "") + " " + r.get("title", ""))
            in_graph = [p for p in pats if f"patent:{p.lower()}" in target_nodes]
            digits = set(re.findall(r"\d{8,11}", r.get("url", "")))
            in_graph += [n["name"] for n in self.g.nodes.values() if n["type"] == "PATENT" and re.sub(r"[A-Z]\d?$", "", n["name"][2:]) in digits]
            q = provenance.quality(r.get("url", ""))
            hits = sum(1 for w in words if w in text)
            item = {"url": r.get("url"), "title": r.get("title"), "query": r["_query"], "quality": q}
            if in_graph and q == provenance.PRIMARY:
                item["why"] = f"primary source for graph node(s) {sorted(set(in_graph))}"
                out["HIGH SIGNAL"].append(item)
            elif in_graph or (q == provenance.PRIMARY and hits >= max(1, len(words) // 2)):
                item["why"] = "in graph" if in_graph else f"primary source sharing {hits}/{len(words)} target terms"
                out["RELATED"].append(item)
            elif hits:
                item["why"] = f"{hits}/{len(words)} target terms in title/snippet/url; not linked by any edge"
                out["POSSIBLE"].append(item)
            else:
                item["why"] = "no target term, not in graph"
                out["NOISE"].append(item)
        return {k: v for k, v in out.items()} | {"counts": {k: len(v) for k, v in out.items()}}

    # ------------------------------------------------------------------ output
    def save(self, absence: bool) -> None:
        (self.outdir / "graph.json").write_text(json.dumps(self.g.to_dict() | {"timeline": self.g.timeline(),
                                                                                  "cards": {nid: self.g.card(nid) for nid, n in self.g.nodes.items() if n["type"] != "UNKNOWN"}}, indent=2, ensure_ascii=False))
        (self.outdir / "negative_space.json").write_text(json.dumps(self.negative | {"mode": "absence (§24)" if absence else "computed (run with --absence to lead the report with it)"}, indent=2, ensure_ascii=False))
        (self.outdir / "captures.json").write_text(json.dumps(self.captures, indent=2))
        # kernel §12 PATENT_HUNT reads these (parsed fields only; full text stays in raw/).
        (self.outdir / "records.json").write_text(json.dumps({p: {k: v for k, v in r.items() if k != "_text"} for p, r in self.records.items()},
                                                             indent=2, ensure_ascii=False, default=str))
        (self.outdir / "run.json").write_text(json.dumps({"result": self.result, "stages": self.stage_log, "claims": [c.__dict__ for c in self.claims],
                                                          "hypotheses": self.hypotheses, "disconfirmation": self.disconfirmation, "money": self.money,
                                                          "pending_pivots": self.pending_pivots, "synonym_tree": getattr(self, "synonym_tree", {}),
                                                          "same_name": getattr(self, "same_name", {}), "coincidence": getattr(self, "coincidence", None),
                                                          "openalex_inventor": self.openalex_inventor, "inventor_other": self.inventor_other,
                                                          "budgets": {"queries": [self.queries_used, self.query_budget], "patent_pages": [self.patents_used, self.patent_budget]}},
                                                         indent=2, ensure_ascii=False, default=str))
        (self.outdir / "report.md").write_text(self.report(absence))

    def report(self, absence: bool) -> str:
        g = self.g
        L = []
        A = L.append
        A(f"# Hunt report — {self.target}")
        A("")
        A(f"Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Method: docs/truth-lens/S3V3N_METHOD.md (USER-ORIGINATED).")
        A(f"Run {self.result['started_at']} → {self.result['finished_at']}. Queries {self.queries_used}/{self.query_budget}, patent pages {self.patents_used}/{self.patent_budget}.")
        A("")
        A("```text")
        A("TARGET:")
        A(f"  {self.target}")
        A("")
        A("OBSERVED:  (fetched this run; raw bytes + sha256 in raw/, captures.json)")
        for c in self.captures:
            A(f"  - {c['url']}  [{c['notes']}]  sha256={c['sha256'][:16]}…  accessed {c['date_accessed']}  nearest archive={c['archive_link'] or 'none returned'}")
        A("")
        A("DOCUMENTED:  (stated by a primary source; edge class DOCUMENTED)")
        for e in [e for e in g.edges if e["evidence_class"] == "DOCUMENTED"][:80]:
            A(f"  - {g.nodes[e['from']]['name']} —{e['relation']}→ {g.nodes[e['to']]['name']}  [{e['date']}]  why: {e['why']}  src: {g.sources[e['source']]['url']}")
        for pub, rec in self.records.items():
            A(f"  - {pub}: legal status '{rec.get('legal_status')}'; events: " + "; ".join(f"{x['date']} {x['code']} {x['title']}" for x in rec.get("legal_events") or []))
            if g.nodes.get(f"patent:{pub.lower()}", {}).get("attrs", {}).get("inventor_self_citations"):
                A(f"  - {pub}: non-patent citations authored by the inventor: {len(g.nodes[f'patent:{pub.lower()}']['attrs']['inventor_self_citations'])}")
        A("")
        A("NAMING VARIANTS (§42; grouped by same_org, nodes NOT merged):")
        orgs = [n["name"] for n in g.nodes.values() if n["type"] in {"AGENCY", "COMPANY"}]
        for grp in disconfirm.org_groups(orgs):
            if len(grp) > 1:
                A(f"  - {' | '.join(grp)}")
        people = [n["name"] for n in g.nodes.values() if n["type"] == "PERSON"]
        for i, a_ in enumerate(people):
            for b_ in people[i + 1:]:
                ta, tb = a_.lower().split(), b_.lower().split()
                if ta and tb and ta[0] == tb[0] and ta[-1] == tb[-1]:
                    A(f"  - PERSON alias candidate: {a_!r} ~ {b_!r} (same first+last name; same person NOT established)")
        A("")
        A("LANGUAGE DRIFT (§13):")
        recs = list(self.records.values())
        for r in recs:
            r.setdefault("materials", [m["material"] for m in pivots.extract_materials(r.get("_text") or "")])
        shifts = [x for i, ra in enumerate(recs) for rb in recs[i + 1:] if (x := synonyms.terminology_shift(ra, rb, disconfirm.same_org))]
        self.shifts = shifts
        for x in shifts:
            A(f"  - {x['status']}: {x['old']['id']} '{x['old']['title']}' ({x['old']['date']}) → {x['new']['id']} '{x['new']['title']}' ({x['new']['date']}); anchors: {'; '.join(x['anchors'])}")
        if not shifts:
            A("  - none (needs >=2 shared anchors and a changed title)")
        A("")
        A("CORRELATED:")
        cor = [h for h in self.hypotheses if h["state"] == "CORRELATED"]
        for h in cor:
            A(f"  - {h['text']} — {h['result']}")
        if not cor:
            A("  - none established this run")
        A("")
        A("INFERRED:")
        A("  - none promoted (no inference rule fired beyond DOCUMENTED/CORRELATED)")
        A("")
        A("MISSING:  NEGATIVE SPACE FINDINGS" + ("  (absence mode §24)" if absence else ""))
        tgt = [p for p in pivots.extract_patent_numbers(self.target)]
        for f in sorted(self.negative["NEGATIVE_SPACE_FINDINGS"], key=lambda f: (f.get("entity") not in tgt, f.get("entity") or "")):
            A(f"  ENTITY:   {f.get('entity')}{'  (target)' if f.get('entity') in tgt else ''}")
            A(f"  EXPECTED: {f['expected']}")
            A(f"  OBSERVED: {f['observed']}")
            A(f"  STATUS:   {' / '.join(f['status'])}; {f['location_status']}")
            A(f"  SEARCHED: {', '.join(map(str, (f.get('searched') or [])[:4]))}")
            A("")
        A("CONTRADICTIONS:")
        for c in g.contradictions:
            A(f"  - {c['topic']}: A='{c['A']['claim']}' ({c['A']['evidence']}) vs B='{c['B']['claim']}' ({c['B']['evidence']}). {c.get('leading_resolution', '')}")
        if not g.contradictions:
            A("  - none found")
        A("")
        A("HYPOTHESES:")
        for h in self.hypotheses:
            A(f"  - {h['id']} [{h['state']}] {h['text']}  test: {h['test']}  result: {h['result']}")
            if h["state"] not in {"DOCUMENTED", "DISPROVEN", "SOURCE_BACKED"}:
                A(f"      S3v3n: that connection is currently {h['state'].lower()}, not documented. (§48)")
        A("")
        A("DISCONFIRMATION:")
        for d in self.disconfirmation:
            A(f"  - [{d['tests']}] {d['query']} → {d['n_results']} results, {d['n_disconfirming_language']} with disconfirming language; answered by {d['answered']}")
            for h in d["hits"][:3]:
                A(f"      · {h['title']} <{h['url']}> matched {h['matched']}")
        for inv, sn in getattr(self, "same_name", {}).items():
            A(f"  - same-name check {inv}: {sn['verdict']} ({sn['records']} records; {sn['affiliations']})")
        if getattr(self, "coincidence", None):
            c = self.coincidence
            A(f"  - coincidence test {c['feature']}: {c['verdict']} (baseline n={c['baseline_n']}, sharing={c['baseline_sharing']}; {c['caveat']})")
        A("")
        A("NEXT PIVOTS:")
        for p in self.pending_pivots[:25]:
            A(f"  - [{p['kind']}] {p['query']}  ({p['reason']})")
        A("```")
        A("")
        A("## Uncertainty (§36)")
        A("")
        A("```text")
        conf = [c for c in self.claims if c.state == "DOCUMENTED" and c.confidence >= 5]
        A("CONFIRMED (primary source states it):")
        for c in conf:
            A(f"  {c.text} — confidence {c.confidence}/5")
        A("DOCUMENTED:")
        A(f"  {sum(1 for e in g.edges if e['evidence_class'] == 'DOCUMENTED')} documented edges (see above)")
        A("CORRELATED:")
        A(f"  {len(cor)} item(s)")
        A("UNKNOWN:")
        unk = [n for n in g.nodes.values() if n["type"] == "UNKNOWN"]
        A(f"  {len(unk)} UNKNOWN NODES (holes left open, not filled) — e.g. " + "; ".join(n["question"][:90] for n in unk[:4]))
        A("HYPOTHESIS:")
        A(f"  {sum(1 for h in self.hypotheses if h['state'] == 'HYPOTHESIS')} untested")
        A("STATUS:")
        A("  NEEDS EVIDENCE for anything not listed as DOCUMENTED.")
        A("```")
        A("")
        A("## Graph growth (§33)")
        A("")
        for it in self.iterations:
            A(f"- iteration {it['iteration']}: +{it['growth']['nodes']} nodes, +{it['growth']['edges']} edges, +{it['growth']['sources']} sources → {'DEEPER' if it['deeper'] else 'NOT DEEPER'}")
        if "deeper_vs_previous_run" in self.result:
            A(f"- vs previous run: {self.result['deeper_vs_previous_run']}")
        A(f"- totals: {g.stats()}; branches: {{{', '.join(f'{k}: {len(v)}' for k, v in sorted(g.branches().items()))}}}; cross-branch edges: {len(g.cross_branch_edges())}")
        if "full_scan" in self.result:
            A("")
            A("## Full scan clusters (§34)")
            A("")
            fs = self.result["full_scan"]
            A(f"Counts: {fs['counts']}")
            for k in ("HIGH SIGNAL", "RELATED", "POSSIBLE", "FALSE POSITIVES"):
                A(f"\n**{k}**")
                for x in fs[k][:10]:
                    A(f"- {x.get('title') or ''} <{x['url']}> — {x['why']}")
        A("")
        A("## Search log (§26)")
        A("")
        ents = self.log.entries()
        A(f"{len(ents)} entries in searchlog.jsonl; dead ends this run: {sum(1 for e in ents if e.get('dead_end'))}; repeat dead ends flagged: {sum(1 for e in ents if e.get('repeat_dead_end') or 'REPEAT DEAD END' in e.get('note', ''))}.")
        A("")
        A("Edges rejected by §41 rules this run: " + str(len(g.rejected)))
        A("")
        return "\n".join(L)
