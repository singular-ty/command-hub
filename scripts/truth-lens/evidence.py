"""Evidence states, confidence and the raw/analysis split (S3v3n Method §16–§18, §25).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Raw layer: RawSource records are frozen once captured (what we actually saw).
Analysis layer: Claim records point at raw sources by id and carry a state,
a 0–5 confidence and an append-only state history. History timestamps can
never go backwards — we never pretend we knew earlier what we learned later.
"""

from __future__ import annotations

import hashlib
import time
from dataclasses import asdict, dataclass, field
from typing import Optional

# §17 — do not blur these.
STATES = (
    "OBSERVED",       # directly saw the artifact/event/data
    "DOCUMENTED",     # a source explicitly states it
    "SOURCE_BACKED",  # supported by identifiable evidence
    "CORRELATED",     # facts align; causation not established
    "INFERRED",       # reasoned interpretation based on evidence
    "HYPOTHESIS",     # possible explanation that needs testing
    "UNVERIFIED",     # claim exists; independent support absent
    "DISPROVEN",      # evidence contradicts the claim sufficiently
)
# §24 / §25 — absence vocabulary. Never merge "not found" with "does not exist".
ABSENCE_OBSERVED = "ABSENCE_OBSERVED"            # expected thing not seen …
SIGNIFICANCE_UNKNOWN = "SIGNIFICANCE_UNKNOWN"    # … and we do not know what that means
NOT_LOCATED = "NOT_LOCATED_IN_CURRENT_SEARCH"
DOES_NOT_EXIST = "DOES_NOT_EXIST"                # only with an establishing source
ABSENCE_STATES = (ABSENCE_OBSERVED, SIGNIFICANCE_UNKNOWN, NOT_LOCATED, DOES_NOT_EXIST)

CONFIDENCE_SCALE = {
    0: "no support",
    1: "weak lead",
    2: "partial support",
    3: "multiple independent indicators",
    4: "strong documented support",
    5: "primary-source confirmation",
}


def now_iso() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


class BackdateError(ValueError):
    pass


@dataclass(frozen=True)
class RawSource:
    """Raw layer (§16). Immutable: if a page changes we capture a new RawSource."""

    id: str
    url: str
    title: str
    accessed: str
    sha256: str
    kind: str = "web"            # patent | sec_filing | contract | paper | web | archive | search_result
    publisher: str = ""
    author: str = ""
    excerpt: str = ""            # verbatim excerpt, never paraphrased
    archive_url: str = ""
    via: str = ""                # adapter / engine that delivered it

    @staticmethod
    def make(url: str, title: str, content: bytes | str, **kw) -> "RawSource":
        data = content.encode("utf-8", "replace") if isinstance(content, str) else (content or b"")
        digest = hashlib.sha256(data).hexdigest()
        sid = "src:" + hashlib.sha256(f"{url}|{digest}".encode()).hexdigest()[:12]
        return RawSource(id=sid, url=url, title=title, accessed=kw.pop("accessed", None) or now_iso(), sha256=digest, **kw)


@dataclass
class Claim:
    """Analysis layer (§16). Text is our reading; source_ids point at the raw layer."""

    id: str
    text: str
    state: str
    confidence: int = 0
    source_ids: list[str] = field(default_factory=list)
    history: list[dict] = field(default_factory=list)
    notes: str = ""

    def __post_init__(self) -> None:
        _check_state(self.state)
        _check_conf(self.confidence)
        if not self.history:
            self.history.append({"ts": now_iso(), "from": None, "to": self.state, "confidence": self.confidence, "reason": "created"})

    def set_state(self, new_state: str, reason: str, ts: Optional[str] = None, confidence: Optional[int] = None) -> None:
        _check_state(new_state)
        if not reason:
            raise ValueError("a state change needs a reason")
        ts = ts or now_iso()
        last = self.history[-1]["ts"] if self.history else ""
        if last and _ts_key(ts) < _ts_key(last):
            raise BackdateError(f"state change at {ts} is earlier than the last recorded change {last}; never back-date (§17)")
        if confidence is not None:
            _check_conf(confidence)
            self.confidence = confidence
        self.history.append({"ts": ts, "from": self.state, "to": new_state, "confidence": self.confidence, "reason": reason})
        self.state = new_state


def _ts_key(ts: str) -> str:
    # ISO strings in one zone compare lexically; normalise "Z"/offset-free forms crudely.
    return ts.replace("Z", "+0000")


def _check_state(s: str) -> None:
    if s not in STATES:
        raise ValueError(f"unknown evidence state {s!r}; use one of {STATES}")


def _check_conf(c: int) -> None:
    if not isinstance(c, int) or not 0 <= c <= 5:
        raise ValueError("confidence must be an int 0–5 (§18)")


def grade(primary_chains: int = 0, secondary_chains: int = 0, weak_chains: int = 0, primary_states_directly: bool = False) -> int:
    """Bottom-up confidence (§18) from *independent provenance chains* (see provenance.py)."""
    total = primary_chains + secondary_chains + weak_chains
    if total == 0:
        return 0
    if primary_chains and primary_states_directly:
        return 5
    if primary_chains and total >= 2:
        return 4
    if total >= 2 and (primary_chains or secondary_chains):
        return 3
    if primary_chains or secondary_chains:
        return 2
    return 1


def absence_finding(expected: str, observed: str, searched: list[str], established_by: Optional[str] = None) -> dict:
    """§24/§25: an absence is data, not proof. DOES_NOT_EXIST requires an establishing source."""
    if established_by:
        status = [DOES_NOT_EXIST]
    else:
        status = [ABSENCE_OBSERVED, SIGNIFICANCE_UNKNOWN]
    return {
        "expected": expected,
        "observed": observed or "None located in current search.",
        "status": status,
        "location_status": DOES_NOT_EXIST if established_by else NOT_LOCATED,
        "searched": searched,
        "established_by": established_by,
    }


class Ledger:
    """Holds both layers side by side, never mixed."""

    def __init__(self) -> None:
        self.raw: dict[str, RawSource] = {}
        self.claims: dict[str, Claim] = {}

    def add_raw(self, src: RawSource) -> RawSource:
        if src.id in self.raw and self.raw[src.id] != src:
            raise ValueError("raw sources are immutable; capture a new one instead")
        self.raw.setdefault(src.id, src)
        return self.raw[src.id]

    def add_claim(self, claim: Claim) -> Claim:
        missing = [s for s in claim.source_ids if s not in self.raw]
        if missing:
            raise ValueError(f"claim cites unknown raw sources: {missing}")
        self.claims[claim.id] = claim
        return claim

    def to_dict(self) -> dict:
        return {"raw_layer": [asdict(s) for s in self.raw.values()], "analysis_layer": [asdict(c) for c in self.claims.values()]}
