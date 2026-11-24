"""AXIOS memory store (kernel §23–§25, §28 MEMORY_UPLOAD / MEMORY_RECALL, §36–§37).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

* Append-only JSONL. Nothing is ever rewritten or deleted: an update is a new item that
  `revises` an older one; a verification is a new `verify` event; a conflict is a new
  `contradiction` record that points at both items. Old entries stay readable.
* Every item carries ID / TYPE / SOURCE / TIMESTAMP / PROVENANCE / EVIDENCE CLASS /
  CONFIDENCE / RELATIONSHIPS / LAST VERIFIED (§23), with RAW and ANALYSIS in separate
  fields (§25).
* Each line is hash-chained (prev_hash → hash) so a silent edit of the file is detectable.
* Recall never invents: it returns EXACT HIT / NEAR MATCH / LATER REFERENCE TO OLDER EVENT /
  RECONSTRUCTED MEMORY / UNVERIFIED MEMORY labels, or "NO VERIFIED MEMORY FOUND".
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Optional

from evidence import EVIDENTIAL, normalize_state, now_iso

MEMORY_CLASSES = ("ENTITY", "PATENT", "PERSON", "PROGRAM", "TECHNOLOGY", "MATERIAL", "EVENT", "SOURCE", "CLAIM",
                  "RELATIONSHIP", "SEARCH", "PATTERN")
ORIGINS = ("primary", "later_reference", "reconstructed", "operator_observation", "operator_claim")
RECALL_LABELS = ("EXACT HIT", "NEAR MATCH", "LATER REFERENCE TO OLDER EVENT", "RECONSTRUCTED MEMORY", "UNVERIFIED MEMORY")
NO_MEMORY = "NO VERIFIED MEMORY FOUND"
GENESIS = "0" * 64


class MemoryError_(ValueError):
    pass


def _tokens(s: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", (s or "").casefold()) if len(w) > 2}


def _canon(d: dict) -> str:
    return json.dumps(d, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


class MemoryStore:
    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lines: list[dict] = []
        if self.path.exists():
            self._lines = [json.loads(l) for l in self.path.read_text().splitlines() if l.strip()]

    # ---------------------------------------------------------------- write (append only)
    def _append(self, rec: dict) -> dict:
        prev = self._lines[-1]["hash"] if self._lines else GENESIS
        body = dict(rec, prev_hash=prev)
        body["hash"] = hashlib.sha256(_canon(body).encode()).hexdigest()
        with self.path.open("a") as fh:
            fh.write(json.dumps(body, ensure_ascii=False) + "\n")
        self._lines.append(body)
        return body

    def upload(self, *, type: str, subject: str, raw: str, source: dict, analysis: str = "", evidence_class: str = "UNVERIFIED",
               confidence: float = 0.0, origin: str = "operator_claim", relationships: Optional[list[dict]] = None,
               event_date: str = "", revises: str = "", tags: Optional[list[str]] = None, timestamp: str = "",
               payload: Optional[dict] = None) -> dict:
        """MEMORY_UPLOAD (§28). `source` = {kind, url|ref, title?, author?, received?}. Claims are not facts:
        an evidential class (OBSERVED/DOCUMENTED/…) requires a source with a url or ref."""
        typ = type.upper().removesuffix(" MEMORY")
        if typ not in MEMORY_CLASSES:
            raise MemoryError_(f"memory type {type!r} not in {MEMORY_CLASSES}")
        ec = normalize_state(evidence_class)
        if origin not in ORIGINS:
            raise MemoryError_(f"origin {origin!r} not in {ORIGINS}")
        if not (raw or "").strip():
            raise MemoryError_("RAW is required (§25): what was actually seen/said, verbatim")
        if not isinstance(source, dict) or not (source.get("kind") or "").strip():
            raise MemoryError_("source is required (§22, §28: preserve source)")
        has_ref = bool((source.get("url") or source.get("ref") or "").strip())
        if ec in EVIDENTIAL and not has_ref:
            raise MemoryError_(f"{ec} needs a source url/ref; operator claims without one stay UNVERIFIED (§28)")
        if origin in ("reconstructed", "later_reference", "operator_claim") and ec in EVIDENTIAL:
            raise MemoryError_(f"a {origin} item cannot be stored as {ec}: tag it UNVERIFIED/HYPOTHESIS until a primary source is attached")
        if not isinstance(confidence, (int, float)) or not 0.0 <= float(confidence) <= 1.0:
            raise MemoryError_("confidence is 0.0–1.0 (§27)")
        if not has_ref and confidence > 0.2:
            raise MemoryError_("confidence above 0.2 (weak lead) needs a source url/ref (§27 evidence-derived)")
        if revises and revises not in self._items():
            raise MemoryError_(f"revises unknown memory id {revises!r}")
        for r in relationships or []:
            if not (r.get("why") or "").strip():
                raise MemoryError_("every relationship needs a 'why' (§38)")
        ts = timestamp or now_iso()
        item = {"record": "item", "type": typ, "subject": subject, "raw": raw, "analysis": analysis, "evidence_class": ec,
                "confidence": round(float(confidence), 2), "origin": origin, "source": source, "timestamp": ts,
                "event_date": event_date, "relationships": relationships or [], "revises": revises, "tags": tags or [],
                "provenance": {"ingested_via": "MEMORY_UPLOAD", "source_kind": source.get("kind"), "received": source.get("received") or ts}}
        if payload is not None:
            item["payload"] = payload
        item["id"] = "mem:" + hashlib.sha256(_canon({k: item[k] for k in ("type", "subject", "raw", "timestamp")}).encode()).hexdigest()[:12]
        if item["id"] in self._items():
            return self._items()[item["id"]]
        stored = self._append(item)
        self._detect_contradictions(stored)
        return stored

    def verify(self, mem_id: str, by_source: dict, note: str = "") -> dict:
        if mem_id not in self._items():
            raise MemoryError_(f"unknown memory id {mem_id!r}")
        if not (by_source.get("url") or by_source.get("ref")):
            raise MemoryError_("verification needs a source url/ref")
        return self._append({"record": "verify", "id": mem_id, "source": by_source, "note": note, "timestamp": now_iso()})

    def contradict(self, a: str, b: str, topic: str, why: str) -> dict:
        items = self._items()
        if a not in items or b not in items:
            raise MemoryError_("both contradicting items must exist")
        if not why.strip():
            raise MemoryError_("a contradiction needs a reason")
        return self._append({"record": "contradiction", "a": a, "b": b, "topic": topic, "why": why, "status": "OPEN",
                             "action": "both preserved; timeline updated, prior entry not erased (§24)", "timestamp": now_iso()})

    def _detect_contradictions(self, new: dict) -> None:
        """Same subject + same type + different RAW from a different source → contradiction record (both kept)."""
        for old in self._items().values():
            if old["id"] == new["id"] or old["type"] != new["type"] or old["subject"].casefold() != new["subject"].casefold():
                continue
            if new.get("revises") == old["id"]:
                continue  # an explicit revision is not a contradiction; the old line stays
            if old["raw"].strip() != new["raw"].strip() and _canon(old["source"]) != _canon(new["source"]):
                self.contradict(old["id"], new["id"], new["subject"], "same subject, different raw statements from different sources")

    # ---------------------------------------------------------------- read
    def _items(self) -> dict[str, dict]:
        return {l["id"]: l for l in self._lines if l.get("record") == "item"}

    def last_verified(self, mem_id: str) -> str:
        v = [l["timestamp"] for l in self._lines if l.get("record") == "verify" and l["id"] == mem_id]
        return v[-1] if v else "NEVER"

    def contradictions(self, mem_id: str | None = None) -> list[dict]:
        cs = [l for l in self._lines if l.get("record") == "contradiction"]
        return [c for c in cs if mem_id is None or mem_id in (c["a"], c["b"])]

    def view(self, mem_id: str) -> dict:
        """§23 fields, raw/analysis separate, contradictions and revision chain attached."""
        it = self._items()[mem_id]
        later = [x["id"] for x in self._items().values() if x.get("revises") == mem_id]
        return {"ID": it["id"], "TYPE": f"{it['type']} MEMORY", "SOURCE": it["source"], "TIMESTAMP": it["timestamp"],
                "PROVENANCE": it["provenance"], "EVIDENCE CLASS": it["evidence_class"], "CONFIDENCE": it["confidence"],
                "RELATIONSHIPS": it["relationships"], "LAST VERIFIED": self.last_verified(mem_id),
                "SUBJECT": it["subject"], "RAW": it["raw"], "ANALYSIS": it["analysis"], "ORIGIN": it["origin"],
                "EVENT DATE": it.get("event_date", ""), "REVISES": it.get("revises", ""), "REVISED BY": later,
                "CONTRADICTIONS": [c["b"] if c["a"] == mem_id else c["a"] for c in self.contradictions(mem_id)]}

    def verify_chain(self) -> dict:
        prev = GENESIS
        for i, l in enumerate(self._lines):
            body = {k: v for k, v in l.items() if k != "hash"}
            if l.get("prev_hash") != prev or hashlib.sha256(_canon(body).encode()).hexdigest() != l.get("hash"):
                return {"ok": False, "broken_at_line": i + 1}
            prev = l["hash"]
        return {"ok": True, "lines": len(self._lines)}

    def recall(self, query: str, near_threshold: float = 0.5) -> dict:
        """MEMORY_RECALL (§28, §37). Never fabricates; returns NO VERIFIED MEMORY FOUND when nothing matches."""
        q = " ".join((query or "").split()).casefold()
        qt = _tokens(q)
        hits = []
        for it in self._items().values():
            subj = it["subject"].casefold()
            hay = f"{it['subject']} {it['raw']} {' '.join(it['tags'])}".casefold()
            if q and (q == subj or q == it["id"] or (len(q) >= 4 and q in hay)):
                match, score = "EXACT HIT", 1.0
            else:
                ht = _tokens(hay)
                score = len(qt & ht) / len(qt) if qt else 0.0
                if score < near_threshold:
                    continue
                match = "NEAR MATCH"
            label = match
            if it["origin"] == "reconstructed":
                label = "RECONSTRUCTED MEMORY"
            elif it["origin"] == "later_reference":
                label = "LATER REFERENCE TO OLDER EVENT"
            elif it["evidence_class"] not in EVIDENTIAL and not (it["source"].get("url") or it["source"].get("ref")):
                label = "UNVERIFIED MEMORY"
            hits.append({"label": label, "match": match, "score": round(score, 3), **self.view(it["id"])})
        order = {k: i for i, k in enumerate(RECALL_LABELS)}
        hits.sort(key=lambda h: (h["match"] != "EXACT HIT", order[h["label"]], -h["score"], h["TIMESTAMP"]))
        if not hits:
            return {"query": query, "result": NO_MEMORY, "items": []}
        return {"query": query, "result": f"{len(hits)} item(s)", "items": hits}
