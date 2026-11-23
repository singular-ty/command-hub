"""Accumulating puzzle-board knowledge graph. Truth tags are never invented for raw hits."""

from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import urlparse

from metrics import canonicalize_url, registrable_host


def _node(nid: str, typ: str, **attrs) -> dict:
    d = {"id": nid, "type": typ}
    d.update({k: v for k, v in attrs.items() if v is not None})
    return d


def merge(board: dict, run: dict, claim_tags: dict[str, dict] | None = None) -> dict:
    """claim_tags: query string -> {tag, note} from an operator dossier, optional."""
    nodes = {n["id"]: n for n in board.get("nodes") or []}
    edges = list(board.get("edges") or [])
    claim_tags = claim_tags or {}

    def add_node(n: dict) -> None:
        if n["id"] in nodes:
            nodes[n["id"]].update({k: v for k, v in n.items() if v is not None})
        else:
            nodes[n["id"]] = n

    run_id = f"run:{run.get('started_at')}"
    add_node(_node(run_id, "run", started_at=run.get("started_at")))

    for q in run.get("queries") or []:
        query = q.get("query") or ""
        qid = f"query:{query}"
        meta = claim_tags.get(query) or {}
        add_node(_node(qid, "claim" if meta else "query", label=query, truth_tag=meta.get("tag"), note=meta.get("note")))
        edges.append({"from": run_id, "to": qid, "type": "asked"})
        for rec in q.get("engines") or []:
            eng = rec.get("engine")
            eid = f"engine:{eng}"
            add_node(_node(eid, "engine", kind=rec.get("kind"), last_status=rec.get("status")))
            edges.append({"from": qid, "to": eid, "type": "queried", "status": rec.get("status")})
            for r in rec.get("results") or []:
                url = r.get("url") or ""
                key = canonicalize_url(url) or url
                sid = f"source:{key}"
                host = registrable_host(url)
                add_node(_node(sid, "source", url=url, host=host, title=r.get("title")))
                edges.append({"from": eid, "to": sid, "type": "ranked", "query": query, "rank": r.get("rank")})
                hid = f"host:{host}"
                if host:
                    add_node(_node(hid, "host", host=host))
                    edges.append({"from": sid, "to": hid, "type": "hosted-on"})

    return {
        "nodes": list(nodes.values()),
        "edges": edges,
        "updated_at": run.get("finished_at"),
        "note": "Truth tags appear only when the operator (or a dossier map) supplied them. SERP hits are untagged sources.",
    }


def load(path: Path) -> dict:
    if path.exists():
        return json.loads(path.read_text())
    return {"nodes": [], "edges": []}


def save(path: Path, board: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(board, indent=2, ensure_ascii=False) + "\n")


# ======================================================================
# Entity graph — S3v3n Method §02, §12, §15, §27, §28, §40, §41
# Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
# ======================================================================

import hashlib as _hashlib
import re as _re

from evidence import STATES as _STATES, now_iso as _now_iso

ENTITY_TYPES = ("PERSON", "COMPANY", "PATENT", "PROGRAM", "MATERIAL", "TECHNOLOGY", "LOCATION", "AGENCY", "CONTRACT", "EVENT", "CONCEPT", "TEXT")
# §40: domains stay separate until a real edge connects them.
BRANCH_OF = {
    "PERSON": "PEOPLE", "COMPANY": "CORPORATE", "PATENT": "PATENT", "PROGRAM": "PROGRAM",
    "MATERIAL": "MATERIALS", "TECHNOLOGY": "TECHNOLOGY", "LOCATION": "LOCATION",
    "AGENCY": "GOVERNMENT", "CONTRACT": "FINANCE", "EVENT": "TIME", "UNKNOWN": "UNKNOWN",
    "CONTRADICTION": "CONTRADICTIONS",
    "CONCEPT": "CONCEPTS", "TEXT": "TEXTS",  # topic mode (non-patent targets)
}
# §41: "they feel related" is not a reason.
_VAGUE_WHY = _re.compile(r"^\s*(?:they\s+)?(?:feel|seem|look|might be|probably|maybe|could be)?\s*(?:related|connected|linked|similar|relevant)\s*\.?\s*$|\b(?:feels?|seems?|looks?)\s+(?:like\s+)?(?:it'?s\s+)?(?:related|connected|linked|relevant)\b|\bgut\s+feeling\b|\bvibes?\b", _re.I)


class EdgeRejected(ValueError):
    pass


def _eid(typ: str, name: str) -> str:
    key = " ".join(str(name).split()).casefold()
    return f"{typ.lower()}:{key}"


class EntityGraph:
    """Reality map (§41): ENTITY → RELATIONSHIP → SOURCE → DATE → EVIDENCE CLASS."""

    def __init__(self) -> None:
        self.nodes: dict[str, dict] = {}
        self.edges: list[dict] = []
        self.rejected: list[dict] = []
        self.sources: dict[str, dict] = {}   # raw-layer index (id -> {url,title,quality,...})
        self.contradictions: list[dict] = []

    # ---- nodes / cards (§27)
    def add_entity(self, typ: str, name: str, *, aliases=(), dates: dict | None = None, source_id: str | None = None,
                   state: str = "DOCUMENTED", attrs: dict | None = None) -> str:
        if typ not in ENTITY_TYPES:
            raise ValueError(f"entity type {typ!r} not in {ENTITY_TYPES}")
        if state not in _STATES:
            raise ValueError(f"unknown evidence state {state!r}")
        nid = _eid(typ, name)
        n = self.nodes.get(nid)
        if n is None:
            n = {"id": nid, "type": typ, "name": name, "branch": BRANCH_OF[typ], "known_names": [name],
                 "dates": {}, "sources": [], "state": state, "attrs": {}, "first_seen": _now_iso()}
            self.nodes[nid] = n
        for a in aliases:
            if a and a not in n["known_names"]:
                n["known_names"].append(a)
        for k, v in (dates or {}).items():
            if v:
                n["dates"].setdefault(k, v)
        for k, v in (attrs or {}).items():
            if v not in (None, "", [], {}):
                n["attrs"][k] = v
        if source_id and source_id not in n["sources"]:
            n["sources"].append(source_id)
        return nid

    def add_unknown(self, near: str, question: str, side: str = "between", *, expected_role: str = "", why_expected: str = "",
                    what_missing: str = "", searches_run=(), possible_explanations=(), next_searches=()) -> str:
        """§02: A → ? → C. Mark the hole as an UNKNOWN NODE; never invent B.
        Kernel §26 UNKNOWN_NODE fields are kept under `unknown_node`; anything not supplied stays NOT RECORDED
        (we do not fill the hole with speculation). Re-adding the same hole merges searches, never renames it."""
        nid = "unknown:" + _hashlib.sha1(f"{near}|{question}".encode()).hexdigest()[:10]
        n = self.nodes.setdefault(nid, {"id": nid, "type": "UNKNOWN", "name": "UNKNOWN NODE", "branch": "UNKNOWN",
                                        "question": question, "near": near, "side": side, "known_names": [], "dates": {},
                                        "sources": [], "state": "HYPOTHESIS", "attrs": {}, "first_seen": _now_iso()})
        u = n.setdefault("unknown_node", {"EXPECTED ROLE": "NOT RECORDED", "WHY EXPECTED": "NOT RECORDED",
                                          "WHAT IS MISSING": question, "SEARCHES RUN": [], "POSSIBLE EXPLANATIONS": [],
                                          "NEXT SEARCHES": []})
        for k, v in (("EXPECTED ROLE", expected_role), ("WHY EXPECTED", why_expected), ("WHAT IS MISSING", what_missing)):
            if v and u[k] in ("NOT RECORDED", question):
                u[k] = v
        for k, vs in (("SEARCHES RUN", searches_run), ("POSSIBLE EXPLANATIONS", possible_explanations), ("NEXT SEARCHES", next_searches)):
            for v in vs or ():
                if v and v not in u[k]:
                    u[k].append(v)
        return nid

    def unknown_nodes(self) -> list[dict]:
        """Kernel §26 view: one UNKNOWN_NODE card per hole."""
        out = []
        for n in self.nodes.values():
            if n["type"] == "UNKNOWN":
                u = n.get("unknown_node") or {"EXPECTED ROLE": "NOT RECORDED", "WHY EXPECTED": "NOT RECORDED", "WHAT IS MISSING": n.get("question", ""),
                                              "SEARCHES RUN": [], "POSSIBLE EXPLANATIONS": [], "NEXT SEARCHES": []}
                near = self.nodes.get(n.get("near"), {}).get("name", n.get("near"))
                out.append({"UNKNOWN_NODE": n["id"], "NEAR": near, **u})
        return out

    def add_source(self, source_id: str, url: str, title: str = "", quality: str = "", kind: str = "", accessed: str = "",
                   tier_override: int | None = None, tier_reason: str = "") -> None:
        from provenance import source_tier  # local import: provenance imports metrics only
        self.sources.setdefault(source_id, {"id": source_id, "url": url, "title": title, "quality": quality, "kind": kind, "accessed": accessed,
                                            "tier": source_tier(url, kind, tier_override, tier_reason)})

    # ---- edges (§41)
    def add_edge(self, a: str, b: str, relation: str, *, why: str, source_id: str, date: str, evidence_class: str) -> dict:
        problems = []
        if a not in self.nodes or b not in self.nodes:
            problems.append("both endpoints must exist as nodes")
        if not why or not why.strip():
            problems.append("missing WHY (why do we think these two things are connected?)")
        elif _VAGUE_WHY.search(why):
            problems.append(f"WHY is a feeling, not evidence: {why!r}")
        if not source_id:
            problems.append("missing source")
        elif source_id not in self.sources:
            problems.append(f"source {source_id!r} is not in the raw layer")
        if not date:
            problems.append("missing date (use the source's date; 'UNDATED' only if the source has none)")
        if evidence_class not in _STATES:
            problems.append(f"evidence class {evidence_class!r} not in {_STATES}")
        if problems:
            rec = {"from": a, "to": b, "relation": relation, "why": why, "source": source_id, "date": date,
                   "evidence_class": evidence_class, "problems": problems, "rejected_at": _now_iso()}
            self.rejected.append(rec)
            raise EdgeRejected("; ".join(problems))
        e = {"from": a, "to": b, "relation": relation, "why": why, "source": source_id, "date": date,
             "evidence_class": evidence_class, "cross_branch": self.nodes[a]["branch"] != self.nodes[b]["branch"],
             "added_at": _now_iso()}
        key = (a, b, relation, source_id)
        if not any((x["from"], x["to"], x["relation"], x["source"]) == key for x in self.edges):
            self.edges.append(e)
        return e

    def try_edge(self, *args, **kw) -> dict | None:
        try:
            return self.add_edge(*args, **kw)
        except EdgeRejected:
            return None

    # ---- views
    def branches(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for n in self.nodes.values():
            out.setdefault(n["branch"], []).append(n["id"])
        return out

    def cross_branch_edges(self) -> list[dict]:
        return [e for e in self.edges if e["cross_branch"]]

    def card(self, nid: str) -> dict:
        n = self.nodes[nid]
        rel = [e for e in self.edges if nid in (e["from"], e["to"])]
        by_type: dict[str, list[str]] = {}
        for e in rel:
            other = e["to"] if e["from"] == nid else e["from"]
            ot = self.nodes[other]["type"]
            by_type.setdefault(ot, []).append(self.nodes[other]["name"])
        return {
            "ENTITY": n["name"], "TYPE": n["type"], "KNOWN_NAMES": n["known_names"], "BRANCH": n["branch"],
            "PEOPLE": by_type.get("PERSON", []), "COMPANIES": by_type.get("COMPANY", []), "AGENCIES": by_type.get("AGENCY", []),
            "PATENTS": by_type.get("PATENT", []), "CONTRACTS": by_type.get("CONTRACT", []), "MATERIALS": by_type.get("MATERIAL", []),
            "PROGRAMS": by_type.get("PROGRAM", []), "TECHNOLOGIES": by_type.get("TECHNOLOGY", []), "DATES": n["dates"],
            "ATTRS": n["attrs"],
            "RELATIONSHIPS": [{"relation": e["relation"], "other": self.nodes[e["to"] if e["from"] == nid else e["from"]]["name"],
                               "why": e["why"], "date": e["date"], "class": e["evidence_class"], "source": e["source"]} for e in rel],
            "SOURCES": [self.sources.get(s, {"id": s}).get("url", s) for s in n["sources"]],
            "STATUS": n["state"],
        }

    def timeline(self) -> list[dict]:
        """§12: every dated node attribute and edge, in chronological order."""
        ev = []
        for n in self.nodes.values():
            for k, v in n["dates"].items():
                ev.append({"date": str(v), "what": f"{n['type']} {n['name']}: {k}", "node": n["id"], "sources": n["sources"][:3]})
        for e in self.edges:
            if e["date"] and e["date"] != "UNDATED":
                ev.append({"date": e["date"], "what": f"{self.nodes[e['from']]['name']} —{e['relation']}→ {self.nodes[e['to']]['name']}", "edge": True, "sources": [e["source"]]})
        ev.sort(key=lambda x: x["date"])
        return ev

    # ---- contradictions (§15)
    def add_contradiction(self, claim_a: dict, claim_b: dict, topic: str) -> dict:
        """claim_* = {claim, source, date, evidence, assumptions}. Both are kept; neither is thrown away."""
        c = {
            "id": "contradiction:" + _hashlib.sha1(f"{topic}|{claim_a.get('claim')}|{claim_b.get('claim')}".encode()).hexdigest()[:10],
            "topic": topic, "A": claim_a, "B": claim_b,
            "questions": ["Can both be true?", "Different dates?", "Different subsidiaries?", "Different definitions?",
                          "Different ownership periods?", "Did the company rename?", "Did the technology rename?",
                          "Did one source become outdated?", "Is one source simply wrong?"],
            "status": "OPEN", "found_at": _now_iso(),
        }
        if not any(x["id"] == c["id"] for x in self.contradictions):
            self.contradictions.append(c)
        return c

    # ---- growth (§33)
    def stats(self) -> dict:
        return {"nodes": len(self.nodes), "edges": len(self.edges), "sources": len(self.sources),
                "unknown_nodes": sum(1 for n in self.nodes.values() if n["type"] == "UNKNOWN"),
                "contradictions": len(self.contradictions), "rejected_edges": len(self.rejected)}

    def snapshot_keys(self) -> dict:
        # Identity is WHAT is known, not which capture said it: a re-fetch of the same page (new bytes → new
        # source id) is not "deeper" (§33). Sources are keyed by URL.
        return {"nodes": set(self.nodes), "edges": {(e["from"], e["to"], e["relation"]) for e in self.edges},
                "sources": {s.get("url") or sid for sid, s in self.sources.items()}}

    @staticmethod
    def growth(before: dict, after: dict) -> dict:
        g = {k: sorted(map(str, after[k] - before[k])) for k in ("nodes", "edges", "sources")}
        g["deeper"] = any(g[k] for k in ("nodes", "edges", "sources"))
        return g

    def to_dict(self) -> dict:
        return {"nodes": list(self.nodes.values()), "edges": self.edges, "sources": list(self.sources.values()),
                "contradictions": self.contradictions, "rejected_edges": self.rejected, "branches": self.branches(),
                "stats": self.stats()}

    @classmethod
    def from_dict(cls, d: dict) -> "EntityGraph":
        g = cls()
        g.nodes = {n["id"]: n for n in d.get("nodes") or []}
        g.edges = list(d.get("edges") or [])
        g.sources = {s["id"]: s for s in d.get("sources") or []}
        g.contradictions = list(d.get("contradictions") or [])
        g.rejected = list(d.get("rejected_edges") or [])
        return g
