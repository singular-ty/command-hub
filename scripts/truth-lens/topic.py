"""Topic mode for hunt.py: the S3v3n loop for non-patent targets (theology, myth, history, claims).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
Method: docs/truth-lens/S3V3N_METHOD.md (USER-ORIGINATED).

Why: the patent loop (loop.Hunt) builds its graph from patent pages. On a target with no patent
number it returns an empty graph (NOT DEEPER) and its site:patents.google.com variants only add
noise. Topic mode tests *claims* instead:

  spec (JSON) = {target, claims:[{id, text, dossier_tag, dossier_urls, queries, support, contra}],
                 expectations:[{id, if_true, expected, queries, pattern}]}

For each claim: re-fetch the sources the earlier write-up cited (§47 old internet: live, robots.txt
checked, else nearest Wayback copy), run the claim's operator queries through opsearch (local
enforcement), fetch the top results, and look for the claim's support / contra patterns in the
fetched text. Supporting sources are collapsed into provenance chains (§14) before counting.

States are mechanical, never "vibes":
  DOCUMENTED            >=2 independent chains, >=1 PRIMARY or STRONG_SECONDARY
  SOURCE_BACKED         >=1 chain
  (a source "supports" only if ALL of the claim's support regexes match its text; contra = ANY contra regex)
  NOT_LOCATED_IN_CURRENT_SEARCH   0 chains (never rounded to DOES_NOT_EXIST, §24/§25)
  DISPROVEN (candidate) 0 support chains and >=2 contra chains incl. one strong; always reviewed by a human
A claim whose support and contra both appear gets a contradiction (§20) and keeps both sides.
Patterns are written before the run (they are in the spec file), so the test is not fitted to results.
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlparse

import disconfirm
import provenance
from evidence import now_iso
from graph import EntityGraph
from searchlog import SearchLog

SNIP = 160


def _host(u: str) -> str:
    return (urlparse(u).hostname or "").lower().removeprefix("www.")


def _sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def find_all(patterns: list[str], text: str) -> list[dict]:
    """Support needs EVERY pattern to match in the same document (AND); else no hits."""
    hits = find(patterns, text)
    return hits if patterns and len(hits) == len(patterns) else []


def find(patterns: list[str], text: str) -> list[dict]:
    """Every pattern is a regex (case-insensitive). Returns one hit per matching pattern with context."""
    out = []
    for p in patterns or []:
        m = re.search(p, text or "", re.I | re.S)
        if m:
            a, b = max(0, m.start() - SNIP), min(len(text), m.end() + SNIP)
            out.append({"pattern": p, "match": m.group(0)[:200], "context": " ".join(text[a:b].split())})
    return out


def grade(support_sources: list[dict], contra_sources: list[dict]) -> dict:
    sup = provenance.independent_counts(support_sources) if support_sources else {"independent_chains": 0, "chains": []}
    con = provenance.independent_counts(contra_sources) if contra_sources else {"independent_chains": 0, "chains": []}
    strong = lambda c: c["quality"] in (provenance.PRIMARY, provenance.STRONG_SECONDARY)  # noqa: E731
    n_sup, n_con = sup["independent_chains"], con["independent_chains"]
    sup_strong = sum(1 for c in sup["chains"] if strong(c))
    con_strong = sum(1 for c in con["chains"] if strong(c))
    if n_sup >= 2 and sup_strong >= 1:
        state, conf = "DOCUMENTED", 5 if any(c["quality"] == provenance.PRIMARY for c in sup["chains"]) else 4
    elif n_sup >= 1:
        state, conf = "SOURCE_BACKED", 3 if sup_strong else 2
    elif n_con >= 2 and con_strong >= 1:
        state, conf = "DISPROVEN", 0
    else:
        state, conf = "NOT_LOCATED_IN_CURRENT_SEARCH", 0
    return {"state": state, "confidence": conf, "support_chains": n_sup, "support_strong_chains": sup_strong,
            "contra_chains": n_con, "contra_strong_chains": con_strong, "contested": n_sup >= 1 and n_con >= 1,
            "support_chain_detail": sup["chains"], "contra_chain_detail": con["chains"]}


class TopicHunt:
    def __init__(self, spec: dict, outdir: Path, *, search_fn: Callable, fetch_fn: Callable, fetch_top: int = 4,
                 query_budget: int = 40, say: Callable = print):
        self.spec, self.out = spec, Path(outdir)
        self.out.mkdir(parents=True, exist_ok=True)
        self.search_fn, self.fetch_fn, self.fetch_top = search_fn, fetch_fn, fetch_top
        self.query_budget, self.queries_used = query_budget, 0
        self.say = say
        self.g = EntityGraph()
        self.log = SearchLog(self.out / "searchlog.jsonl")
        self.texts: dict[str, dict] = {}   # url -> {text, via, sha256, status}
        self.claims: list[dict] = []
        self.expect: list[dict] = []
        self.kill: list[dict] = []
        self.blocks: list[dict] = []
        self.stages: list[dict] = []

    def stage(self, name: str, detail: str) -> None:
        self.stages.append({"ts": now_iso(), "stage": name, "detail": detail})
        self.say(f"  {name}: {detail}")

    # ---------------------------------------------------------------- io
    def _text(self, url: str) -> dict:
        if url in self.texts:
            return self.texts[url]
        try:
            rec = self.fetch_fn(url)
        except Exception as exc:  # noqa: BLE001 — a malformed result URL must not end the hunt
            rec = {"status": "error", "why": f"fetch raised {type(exc).__name__}: {str(exc)[:120]}"}
        if rec.get("bytes"):
            raw = self.out / "raw"
            raw.mkdir(exist_ok=True)
            (raw / f"{rec['sha256'][:16]}.txt").write_text(rec.get("text") or "")
            rec.pop("bytes", None)
        if rec.get("status") != "ok":
            self.blocks.append({"url": url, "status": rec.get("status"), "why": rec.get("why"), "ts": now_iso()})
        self.texts[url] = rec
        return rec

    def _search(self, q: str, purpose: str) -> list[dict]:
        if self.queries_used >= self.query_budget:
            self.log.log(q, "opsearch", "skipped", 0, [], note=f"budget exhausted ({purpose})")
            return []
        self.queries_used += 1
        res = self.search_fn(q)
        answered = [s["source"] for s in res.get("sources") or [] if s.get("status") == "ok"]
        blocked = [s["source"] for s in res.get("sources") or [] if s.get("status") == "blocked"]
        for b in blocked:
            self.blocks.append({"query": q, "source": b, "status": "blocked", "ts": now_iso()})
        rows = res.get("results") or []
        self.log.log(q, "opsearch", "ok" if answered else ("blocked" if blocked else "error"), len(rows),
                     [r["url"] for r in rows[:3]], note=f"{purpose}; answered={answered}; blocked={blocked}")
        return rows

    # ---------------------------------------------------------------- loop
    def _check(self, item: dict, kind: str) -> dict:
        support = item.get("support") or item.get("pattern") or []
        contra = item.get("contra") or []
        cited, searched, sup_src, con_src, seen_hosts = [], [], [], [], {}
        for u in item.get("dossier_urls") or []:
            t = self._text(u)
            hits = find_all(support, t.get("text") or "")
            chits = find(contra, t.get("text") or "")
            cited.append({"url": u, "status": t.get("status"), "via": t.get("via"), "why": t.get("why"),
                          "sha256": t.get("sha256"), "support_hits": hits, "contra_hits": chits})
            if hits:
                sup_src.append({"id": u, "url": u, "text": t.get("text", "")[:20000], "kind": item.get("kind", "")})
            if chits:
                con_src.append({"id": u, "url": u, "text": t.get("text", "")[:20000]})
        for q in item.get("queries") or []:
            rows = self._search(q, f"{kind} {item['id']}")
            picked = 0
            for r in rows:
                if picked >= self.fetch_top:
                    break
                u = r["url"]
                if not _host(u):
                    self.blocks.append({"url": u, "status": "skipped", "why": "result URL has no host (engine redirect stub); not fetched", "ts": now_iso()})
                    continue
                if any(c["url"] == u for c in cited) or u in [s["url"] for s in searched]:
                    continue
                h = _host(u)
                if seen_hosts.get(h, 0) >= 2:
                    continue
                seen_hosts[h] = seen_hosts.get(h, 0) + 1
                picked += 1
                t = self._text(u)
                body = (t.get("text") or "") if t.get("status") == "ok" else ""
                hits = find_all(support, body)
                chits = find(contra, body)
                searched.append({"query": q, "url": u, "title": r.get("title"), "rank": r.get("rank"), "status": t.get("status"),
                                 "via": t.get("via"), "why": t.get("why"), "support_hits": hits, "contra_hits": chits,
                                 "quality": provenance.quality(u)})
                if hits:
                    sup_src.append({"id": u, "url": u, "title": r.get("title"), "text": body[:20000]})
                if chits:
                    con_src.append({"id": u, "url": u, "title": r.get("title"), "text": body[:20000]})
        g = grade(sup_src, con_src)
        return {"cited": cited, "searched": searched, "grade": g}

    def run(self) -> dict:
        sp = self.spec
        started = now_iso()
        topic = self.g.add_entity("CONCEPT", sp["target"], state="UNVERIFIED")
        self.stage("DEFINE THE TARGET", sp["target"])
        self.stage("STRIP ASSUMPTIONS", f"{len(sp.get('claims') or [])} earlier claims re-tested as UNVERIFIED; their earlier tags are not inputs to grading")
        for c in sp.get("claims") or []:
            r = self._check(c, "claim")
            g = r["grade"]
            cid = self.g.add_entity("CONCEPT", f"{c['id']}: {c['text'][:90]}", state=g["state"] if g["state"] != "NOT_LOCATED_IN_CURRENT_SEARCH" else "UNVERIFIED",
                                    attrs={"claim": c["text"], "dossier_tag": c.get("dossier_tag")})
            for s in r["cited"] + r["searched"]:
                if s.get("support_hits") or s.get("contra_hits"):
                    sid = "src:" + hashlib.sha1(s["url"].encode()).hexdigest()[:10]
                    self.g.add_source(sid, s["url"], s.get("title") or "", provenance.quality(s["url"]), "web", now_iso())
                    if s.get("support_hits"):
                        self.g.try_edge(cid, topic, "supported_by_text", why=f"fetched text matches {s['support_hits'][0]['match']!r}",
                                        source_id=sid, date="UNDATED", evidence_class="SOURCE_BACKED")
                    if s.get("contra_hits"):
                        self.g.try_edge(cid, topic, "contradicted_by_text", why=f"fetched text matches {s['contra_hits'][0]['match']!r}",
                                        source_id=sid, date="UNDATED", evidence_class="SOURCE_BACKED")
            if g["contested"]:
                self.g.add_contradiction({"claim": c["text"], "side": "support"}, {"claim": c["text"], "side": "contra"}, c["id"])
            if g["state"] == "NOT_LOCATED_IN_CURRENT_SEARCH":
                self.g.add_unknown(cid, f"No fetched source supports: {c['text']}", side="negative_space")
            self.claims.append({**c, **r, "state": g["state"], "confidence": g["confidence"]})
            self.stage("GRADE CLAIM", f"{c['id']} → {g['state']} (support chains {g['support_chains']}, contra {g['contra_chains']})")
        for e in sp.get("expectations") or []:
            r = self._check(e, "expectation")
            present = r["grade"]["support_chains"] >= 1
            st = "PRESENT_AS_EXPECTED" if present else "ABSENCE_OBSERVED"
            if not present:
                self.g.add_unknown(topic, f"EXPECTED: {e['expected']} (if {e['if_true']}) OBSERVED: not located", side="negative_space")
            self.expect.append({**e, **r, "state": st, "significance": "SIGNIFICANCE_UNKNOWN" if not present else "n/a"})
            self.stage("MAP NEGATIVE SPACE", f"{e['id']} → {st}")
        # §19: tool-generated kill queries on the target label.
        for item in disconfirm.queries(sp.get("kill_label") or sp["target"], {})[:2]:
            rows = self._search(item["query"], f"§19 disconfirm: {item['tests']}")
            self.kill.append({**item, **disconfirm.score_hits(rows)})
        self.stage("SEARCH FOR DISPROOF", f"{len(self.kill)} kill queries; {sum(k['n_disconfirming_language'] for k in self.kill)} results with disconfirming language")
        self.result = {"target": sp["target"], "started_at": started, "finished_at": now_iso(), "queries_used": self.queries_used,
                       "fetches": len(self.texts), "fetch_ok": sum(1 for t in self.texts.values() if t.get("status") == "ok"),
                       "blocks": self.blocks}
        self.save()
        return self.result

    # ---------------------------------------------------------------- output
    def save(self) -> None:
        slim = lambda xs: [{k: v for k, v in x.items()} for x in xs]  # noqa: E731
        (self.out / "run.json").write_text(json.dumps({"result": self.result, "stages": self.stages, "claims": slim(self.claims),
                                                       "expectations": slim(self.expect), "disconfirmation": self.kill,
                                                       "fetch_index": {u: {k: v for k, v in t.items() if k != "text"} for u, t in self.texts.items()}},
                                                      indent=2, ensure_ascii=False, default=str) + "\n")
        (self.out / "graph.json").write_text(json.dumps(self.g.to_dict(), indent=2, ensure_ascii=False, default=str) + "\n")
        (self.out / "report.md").write_text(self.report())

    def report(self) -> str:
        sp, R = self.spec, self.result
        L = [f"# Hunt report (topic mode) — {sp['target']}", "",
             "Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Method: docs/truth-lens/S3V3N_METHOD.md (USER-ORIGINATED).",
             f"Run {R['started_at']} → {R['finished_at']}. Queries {R['queries_used']}, fetches {R['fetches']} ({R['fetch_ok']} ok, {len(R['blocks'])} blocked/failed, logged as data).", "",
             "```text", "TARGET:", f"  {sp['target']}", "", "OBSERVED:  (fetched this run; sha256 of extracted text, raw/ holds the text)"]
        for u, t in self.texts.items():
            if t.get("status") == "ok":
                L.append(f"  - {u}  [{t.get('via')}] sha256={(t.get('sha256') or '')[:16]}")
        def ev(c):
            hits = [s for s in c["cited"] + c["searched"] if s.get("support_hits")]
            return "; ".join(f"{s['url']} ⟨{s['support_hits'][0]['context'][:150]}⟩" for s in hits[:3])
        for st, label in (("DOCUMENTED", "DOCUMENTED:"), ("SOURCE_BACKED", "SOURCE_BACKED (supporting chains found, below the DOCUMENTED bar of >=2 chains incl. a strong one):")):
            L += ["", label]
            for c in self.claims:
                if c["state"] == st:
                    L.append(f"  - [{c['id']}] {c['text']}  (conf {c['confidence']}/5; chains {c['grade']['support_chains']})  ev: {ev(c)}")
        L += ["", "INFERRED:", "  - none generated by the tool (inference is left to the analyst; see JOURNEY2_REPORT.md)", "", "MISSING:  (§24 negative space; absence is data, not proof)"]
        for c in self.claims:
            if c["state"] == "NOT_LOCATED_IN_CURRENT_SEARCH":
                cit = ", ".join(f"{x['url']}={x['status']}" for x in c["cited"]) or "none cited"
                L.append(f"  - [{c['id']}] NOT LOCATED IN CURRENT SEARCH: {c['text']}  (earlier citations: {cit}; queries: {c.get('queries')})")
        for e in self.expect:
            L.append(f"  - [{e['id']}] if {e['if_true']} → expected {e['expected']}: {e['state']}" + (" (SIGNIFICANCE_UNKNOWN)" if e["state"] == "ABSENCE_OBSERVED" else f" ← {ev(e)}"))
        L += ["", "CONTRADICTIONS:"]
        for c in self.claims:
            if c["grade"]["contested"]:
                con = [s for s in c["cited"] + c["searched"] if s.get("contra_hits")]
                L.append(f"  - [{c['id']}] support and contra both present. contra: " + "; ".join(f"{s['url']} ⟨{s['contra_hits'][0]['context'][:150]}⟩" for s in con[:2]))
        L += ["", "HYPOTHESES:", "  - S3v3n: any link beyond the graded claims is currently inferred, not documented.", "", "DISCONFIRMATION:"]
        for c in self.claims:
            if c["state"] == "DISPROVEN":
                L.append(f"  - [{c['id']}] DISPROVEN candidate (needs human review): {c['text']}")
        for k in self.kill:
            L.append(f"  - kill query {k['query']!r}: {k['n_disconfirming_language']}/{k['n_results']} results carry disconfirming language")
        L += ["", "NEXT PIVOTS:"]
        for c in self.claims:
            if c["state"] in ("NOT_LOCATED_IN_CURRENT_SEARCH", "SOURCE_BACKED"):
                L.append(f"  - [{c['id']}] find a second independent chain (primary text, journal, or archive)")
        L += ["", "BLOCKS / FAILURES (data):"]
        for b in self.blocks:
            L.append(f"  - {b}")
        L += ["```", ""]
        return "\n".join(L)


# ---------------------------------------------------------------- live fetch (polite, legal)

def make_fetch(ua: str, egress: dict) -> Callable[[str], dict]:
    import opsources
    from robots import allowed
    from session import new_session, request

    def pdf_text(data: bytes) -> Optional[str]:
        with tempfile.NamedTemporaryFile(suffix=".pdf") as f:
            f.write(data)
            f.flush()
            try:
                return subprocess.run(["pdftotext", "-q", "-l", "60", f.name, "-"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
            except Exception:  # noqa: BLE001
                return None

    def wayback(url: str, why: str) -> dict:
        try:
            c = opsources.cache_lookup(re.sub(r"^https?://", "", url), None, ua, egress)
            snap = c.get("closest") or {}
            if snap.get("available") and snap.get("timestamp"):
                t = opsources.wayback_text(snap["timestamp"], url, ua, egress)
                if t:
                    return {"status": "ok", "via": f"wayback id_ {snap['timestamp']} (live: {why})", "text": t, "sha256": _sha(t.encode()), "bytes": len(t)}
        except Exception as exc:  # noqa: BLE001
            why += f"; wayback error {exc}"
        return {"status": "unavailable", "via": None, "why": why + "; no Wayback copy"}

    def fetch(url: str) -> dict:
        ok, why = allowed(url, ua, egress)
        if not ok:
            return wayback(url, f"robots: {why}")
        sess = new_session(ua, egress)
        try:
            resp = request(sess, "GET", url, gap=4.0, timeout=40, retries_on_429=1)
        except Exception as exc:  # noqa: BLE001
            return wayback(url, f"fetch failed: {str(exc)[:120]}")
        finally:
            sess.close()
        if resp.status_code in {401, 403, 429, 503}:
            return wayback(url, f"blocked HTTP {resp.status_code} (recorded; not retried under another identity)")
        if not resp.ok:
            return wayback(url, f"HTTP {resp.status_code}")
        ctype = resp.headers.get("Content-Type", "")
        if "pdf" in ctype or url.lower().endswith(".pdf"):
            t = pdf_text(resp.content)
            via = "live pdf (robots.txt checked)"
        elif "html" in ctype or "text" in ctype or "json" in ctype:
            t = opsources._html_to_text(resp.text)  # noqa: SLF001
            via = "live (robots.txt checked)"
        else:
            return {"status": "unparsed", "why": f"content-type {ctype!r}"}
        if not t or len(t.strip()) < 200:
            return wayback(url, "live text empty (JS page?)")
        return {"status": "ok", "via": via, "text": t, "sha256": _sha(t.encode()), "bytes": len(t)}

    return fetch


def main(argv=None) -> int:
    import argparse
    import os
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import opsearch
    from session import resolve_egress, resolve_profile
    ap = argparse.ArgumentParser(description="hunt topic mode (non-patent targets)")
    ap.add_argument("spec", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--fetch-top", type=int, default=4)
    ap.add_argument("--query-budget", type=int, default=40)
    ap.add_argument("--sources", default="searxng,wikipedia,openalex")
    a = ap.parse_args(argv)
    spec = json.loads(a.spec.read_text())
    egress, ua = resolve_egress(), resolve_profile()["user_agent"]
    srcs = a.sources.split(",")
    h = TopicHunt(spec, a.out, search_fn=lambda q: opsearch.run(q, srcs, count=10, fetch_top=0, live_fetch=False),
                  fetch_fn=make_fetch(ua, egress), fetch_top=a.fetch_top, query_budget=a.query_budget)
    r = h.run()
    print(f"report: {a.out / 'report.md'}  queries={r['queries_used']} fetches={r['fetches']} ok={r['fetch_ok']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
