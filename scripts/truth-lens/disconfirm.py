"""Disconfirmation mode and coincidence tests (S3v3n Method §19, §29, §37).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
"""

from __future__ import annotations

import re
from collections import Counter

# §19 verbatim list.
KILL_TERMS = ["debunk", "correction", "retraction", "alternate explanation", "false attribution", "same-name person",
              "company rename", "duplicate patent", "expired patent", "abandoned application", "unrelated assignee",
              "terminology mismatch", "timeline conflict"]

DEBUNK_WORDS = re.compile(r"\b(debunk\w*|hoax|fake|myth|not real|pseudoscien\w*|skeptic\w*|bogus|nonsense|doesn'?t work|impossible|fringe|crackpot|retract\w*|correction)\b", re.I)


def queries(target_label: str, entities: dict) -> list[dict]:
    """Auto-generate kill queries. entities: {patent, title, inventors, assignees}."""
    qs = []
    t = f'"{target_label}"'
    for k in ["debunk", "correction", "retraction", "alternate explanation", "false attribution"]:
        qs.append({"query": f"{t} {k}", "tests": k})
    title = entities.get("title")
    if title:
        qs.append({"query": f'"{title}" debunked OR skeptic OR hoax', "tests": "debunk"})
        qs.append({"query": f'"{title}" duplicate OR continuation', "tests": "duplicate patent"})
    for inv in entities.get("inventors") or []:
        qs.append({"query": f'"{inv}" -navy', "tests": "same-name person"})
        qs.append({"query": f'"{inv}" criticism OR skeptic', "tests": "debunk"})
    for a in entities.get("assignees") or []:
        qs.append({"query": f'"{a}" "{entities.get("patent", "")}" statement', "tests": "unrelated assignee / false attribution"})
    if entities.get("patent"):
        qs.append({"query": f'"{entities["patent"]}" abandoned OR lapsed OR expired', "tests": "expired patent / abandoned application"})
    return qs


def score_hits(results: list[dict]) -> dict:
    """Which disconfirming results actually contain disconfirming language (title/snippet)."""
    hits = []
    for r in results:
        text = f"{r.get('title', '')} {r.get('snippet', '')}"
        m = DEBUNK_WORDS.findall(text)
        if m:
            hits.append({"url": r.get("url"), "title": r.get("title"), "matched": sorted({x.lower() for x in m})})
    return {"n_results": len(results), "n_disconfirming_language": len(hits), "hits": hits}


def overlap_rarity(feature: set, target_features: set, baselines: list[set]) -> dict:
    """§29: how often does an unrelated baseline share the same overlap?

    rarity = 1 - (baselines sharing every element of `feature`) / len(baselines).
    Small baselines are reported as such; this is a sanity test, not a p-value.
    """
    if not feature <= target_features:
        raise ValueError("feature must be present in the target")
    n = len(baselines)
    share = sum(1 for b in baselines if feature <= b)
    rarity = None if n == 0 else round(1 - share / n, 4)
    verdict = "NO BASELINE" if n == 0 else ("COMMON — coincidence plausible" if share / n >= 0.2 else "RARE in this baseline")
    return {"feature": sorted(feature), "baseline_n": n, "baseline_sharing": share, "rarity": rarity, "verdict": verdict,
            "caveat": "baseline size %d; rarity in a small/hand-picked baseline is weak evidence" % n}


_ORG_STOP = {"us", "u", "s", "usa", "united", "states", "america", "of", "the", "department", "dept", "secretary", "represented",
             "by", "as", "and", "inc", "llc", "ltd", "corp", "corporation", "co", "company", "government", "maryland"}


def _org_tokens(name: str) -> set:
    return {t for t in re.findall(r"[a-z0-9]+", (name or "").lower()) if t not in _ORG_STOP}


def same_org(a: str, b: str) -> bool:
    """Naming-variant test (§42): 'US Department of Navy' ~ 'The United States Of America As Represented By The
    Secretary Of The Navy' ~ 'United States, Nary, Secretary of' (a typo in a real record). Token sets after
    dropping boilerplate must match, allowing one-letter typos (difflib ratio >= 0.75)."""
    from difflib import SequenceMatcher

    ta, tb = _org_tokens(a), _org_tokens(b)
    if not ta or not tb:
        return False
    def covered(x, y):
        return all(any(t == u or (len(t) >= 4 and SequenceMatcher(None, t, u).ratio() >= 0.75) for u in y) for t in x)
    return covered(ta, tb) or covered(tb, ta)


def org_groups(names: list[str]) -> list[list[str]]:
    groups: list[list[str]] = []
    for n in names:
        for g in groups:
            if same_org(n, g[0]):
                if n not in g:
                    g.append(n)
                break
        else:
            groups.append([n])
    return groups


def same_name_check(name: str, records: list[dict]) -> dict:
    """§29 'Are these actually the same person?' Records: [{source, affiliation, location?, date?}] mentioning `name`.
    Affiliation spelling variants of one organisation are grouped (same_org) before comparing."""
    affs = Counter((r.get("affiliation") or "UNKNOWN").strip().lower() for r in records)
    distinct = [g for g in org_groups([a for a in affs if a != "unknown"])]
    if not records:
        verdict = "NO RECORDS"
    elif len(distinct) <= 1:
        verdict = "CONSISTENT AFFILIATION — same person is CORRELATED, not established"
    else:
        verdict = "POSSIBLE SAME-NAME COLLISION — affiliations differ"
    return {"name": name, "records": len(records), "affiliations": dict(affs), "affiliation_groups": distinct, "verdict": verdict}
