"""Per-operator compliance scoring — the detector core and the local hard filter.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Each operator group is checked against each result and gets one of three states:

  pass     the result provably obeys the operator
  fail     the result provably violates it
  unknown  we lack the evidence (e.g. intext: with only a truncated snippet,
           inurl: on a domain-only manual capture, before: with no date)

Compliance = pass / (pass + fail). Unknowns are reported, never counted as
either side. That is the honesty rule: a snippet that lacks a word does not
prove the page lacks it.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Iterable, Optional
from urllib.parse import unquote, urlparse

from operator_parser import Clause, ParsedQuery, parse

PASS, FAIL, UNKNOWN = "pass", "fail", "unknown"

_NON_ALNUM = re.compile(r"[^0-9a-z]+")


def norm_text(s: str) -> str:
    return " " + " ".join(_NON_ALNUM.sub(" ", (s or "").lower()).split()) + " "


def _contains(hay_norm: str, needle: str) -> bool:
    n = norm_text(needle)
    return bool(n.strip()) and n in hay_norm


def _field(result: dict, key: str):
    v = result.get(key)
    if v in (None, ""):
        v = (result.get("extra") or {}).get(key)
    return v


def _host_of(result: dict) -> tuple[str, str]:
    """(host, precision) where precision is url | host | none."""
    url = result.get("url") or ""
    precision = _field(result, "url_precision") or ("url" if url.startswith(("http://", "https://")) else "none")
    if url.startswith("label:") or not url:
        return "", "none"
    host = (urlparse(url).hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if precision in {"host", "alias"}:
        return host, "host"
    return host, "url" if host else "none"


def _parse_date(value) -> Optional[date]:
    if not value:
        return None
    s = str(value).strip()
    m = re.match(r"(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?", s)
    if not m:
        return None
    y = int(m.group(1))
    mo = int(m.group(2) or 1)
    d = int(m.group(3) or 1)
    try:
        return date(y, mo, d)
    except ValueError:
        return None


def _bound(value: str) -> Optional[date]:
    return _parse_date(value)


def site_matches(host: str, path: str, value: str) -> bool:
    v = value.lower().strip().lstrip(".")
    if not v:
        return False
    vhost, _, vpath = v.partition("/")
    host_ok = host == vhost or host.endswith("." + vhost)
    if not host_ok:
        return False
    if vpath:
        return path.lower().lstrip("/").startswith(vpath)
    return True


def check_clause(c: Clause, result: dict, body: Optional[str] = None) -> str:
    """State for one clause, before negation is applied to presence checks."""
    url = result.get("url") or ""
    host, precision = _host_of(result)
    parts = urlparse(url) if precision == "url" else None
    path = parts.path if parts else ""
    title = result.get("title") or ""
    snippet = result.get("snippet") or ""
    body = body if body is not None else result.get("body")

    def presence(needle: str, fields: list[str], definitive_absence: bool) -> str:
        hay = norm_text(" ".join(fields))
        found = _contains(hay, needle)
        if c.negate:
            if found:
                return FAIL
            return PASS if definitive_absence else UNKNOWN
        if found:
            return PASS
        return FAIL if definitive_absence else UNKNOWN

    op = c.op
    if op == "site":
        if not host:
            return UNKNOWN
        if "/" in c.value and precision != "url":
            return UNKNOWN
        hit = site_matches(host, path, c.value)
        return (FAIL if hit else PASS) if c.negate else (PASS if hit else FAIL)
    if op == "inurl":
        if not host:
            return UNKNOWN
        full = unquote(url).lower()
        hit = c.value.lower() in (full if precision == "url" else host)
        if not hit and precision != "url":
            return UNKNOWN  # domain-only capture: path unseen
        return (FAIL if hit else PASS) if c.negate else (PASS if hit else FAIL)
    if op == "filetype":
        mime = (_field(result, "mime") or "").lower()
        if precision != "url" and not mime:
            return UNKNOWN
        ext_hit = path.lower().endswith("." + c.value)
        mime_hit = bool(mime) and c.value in mime
        hit = ext_hit or mime_hit
        return (FAIL if hit else PASS) if c.negate else (PASS if hit else FAIL)
    if op == "intitle":
        if not title:
            return UNKNOWN
        truncated = title.rstrip().endswith(("...", "…"))
        return presence(c.value, [title], definitive_absence=not truncated)
    if op in {"intext", "phrase", "term"}:
        # intext: is body text only; plain terms/phrases may also match the URL (Google does).
        fields = [title, snippet] + ([] if op == "intext" else [unquote(url)])
        if body:
            fields.append(body)
        return presence(c.value, fields, definitive_absence=bool(body))
    if op == "around":
        n = int(c.extra.get("n") or 0)
        text = " ".join(x for x in [title, snippet, body or ""] if x)
        words = norm_text(text).split()
        left = norm_text(c.extra.get("left", "")).split()
        right = norm_text(c.extra.get("right", "")).split()
        if not words or not left or not right:
            return UNKNOWN

        def positions(seq):
            k = len(seq)
            return [i for i in range(len(words) - k + 1) if words[i : i + k] == seq]

        lp, rp = positions(left), positions(right)
        hit = any(abs(a - b) <= n + max(len(left), len(right)) for a in lp for b in rp)
        if hit:
            return FAIL if c.negate else PASS
        return (PASS if c.negate else FAIL) if body else UNKNOWN
    if op in {"before", "after"}:
        d = _parse_date(_field(result, "date"))
        b = _bound(c.value)
        if not b:
            return UNKNOWN
        if not d:
            # Earliest archive snapshot proves the page existed by that date, so it
            # can prove before: (snapshot < bound). It can never prove after:.
            seen = _parse_date(_field(result, "existed_by"))
            if op == "before" and seen and seen < b:
                return FAIL if c.negate else PASS
            return UNKNOWN
        ok = d < b if op == "before" else d >= b
        if c.negate:
            ok = not ok
        return PASS if ok else FAIL
    if op == "related":
        return UNKNOWN  # cannot be enforced locally; native-only
    return UNKNOWN


def check_group(group: list[Clause], result: dict, body: Optional[str] = None) -> str:
    states = [check_clause(c, result, body) for c in group]
    if PASS in states:
        return PASS
    if all(s == FAIL for s in states):
        return FAIL
    return UNKNOWN


def group_key(group: list[Clause]) -> str:
    return " OR ".join(c.key() for c in group)


def check_result(parsed: ParsedQuery, result: dict, body: Optional[str] = None) -> dict[str, str]:
    return {group_key(g): check_group(g, result, body) for g in parsed.operator_groups()}


def score(parsed: ParsedQuery | str, results: Iterable[dict], bodies: Optional[dict] = None) -> dict:
    if isinstance(parsed, str):
        parsed = parse(parsed)
    bodies = bodies or {}
    rows = list(results)
    per_op: dict[str, dict] = {}
    per_result = []
    any_fail = 0
    for r in rows:
        states = check_result(parsed, r, bodies.get(r.get("url") or ""))
        per_result.append({"url": r.get("url"), "states": states})
        if FAIL in states.values():
            any_fail += 1
        for k, s in states.items():
            slot = per_op.setdefault(k, {PASS: 0, FAIL: 0, UNKNOWN: 0})
            slot[s] += 1
    for k, slot in per_op.items():
        decided = slot[PASS] + slot[FAIL]
        slot["compliance"] = round(slot[PASS] / decided, 4) if decided else None
        slot["verifiable_fraction"] = round(decided / len(rows), 4) if rows else None
    comps = [v["compliance"] for v in per_op.values() if v["compliance"] is not None]
    return {
        "query": parsed.raw,
        "n_results": len(rows),
        "operators": per_op,
        "compliance_mean": round(sum(comps) / len(comps), 4) if comps else None,
        "verifiable_operators": len(comps),
        "results_with_violation": any_fail,
        "violation_rate": round(any_fail / len(rows), 4) if rows else None,
        "per_result": per_result,
    }


def hard_filter(parsed: ParsedQuery, results: list[dict], bodies: Optional[dict] = None, strict: bool = False) -> tuple[list[dict], list[dict]]:
    """Return (kept, rejected). Non-strict keeps unknowns; strict requires every group to pass."""
    bodies = bodies or {}
    kept, rejected = [], []
    for r in results:
        states = check_result(parsed, r, bodies.get(r.get("url") or ""))
        r = dict(r, operator_states=states)
        if FAIL in states.values() or (strict and any(s != PASS for s in states.values())):
            rejected.append(r)
        else:
            kept.append(r)
    return kept, rejected
