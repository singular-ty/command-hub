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
