"""Append-only search log + dead-query memory (S3v3n Method §26).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""

from __future__ import annotations

import json
import time
from pathlib import Path


def _norm(q: str) -> str:
    return " ".join((q or "").split()).casefold()


class SearchLog:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._entries = self._load()

    def _load(self) -> list[dict]:
        if not self.path.exists():
            return []
        return [json.loads(l) for l in self.path.read_text().splitlines() if l.strip()]

    def entries(self) -> list[dict]:
        return list(self._entries)

    def prior(self, query: str, engine: str | None = None) -> list[dict]:
        nq = _norm(query)
        return [e for e in self._entries if _norm(e["query"]) == nq and (engine is None or e["engine"] == engine)]

    def is_dead(self, query: str, engine: str | None = None) -> bool:
        """Dead = every prior run of this query on this engine was an answered dead end (blocks don't count)."""
        p = [e for e in self.prior(query, engine) if e.get("status") == "ok"]
        return bool(p) and all(e.get("dead_end") for e in p)

    def log(self, query: str, engine: str, status: str, result_count: int, useful_nodes: list[str], next_pivot: list[str] | None = None,
            note: str = "") -> dict:
        dead = status == "ok" and not useful_nodes
        e = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "query": query, "engine": engine, "status": status,
            "result_count": result_count, "useful_nodes": useful_nodes, "dead_end": dead,
            "repeat_dead_end": self.is_dead(query, engine) and dead, "next_pivot": next_pivot or [], "note": note,
        }
        with self.path.open("a") as fh:  # append-only
            fh.write(json.dumps(e, ensure_ascii=False) + "\n")
        self._entries.append(e)
        return e
