"""Synonym attack, naming-gap clusters and the query mutator (S3v3n Method §05, §06, §20, §34, §39, §42, §46).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Clusters are SEARCH VECTORS, not equivalences: "I'm not saying those are all the
same thing … they're SEARCH VECTORS" (§06). The two USER lists are copied from
the method verbatim. AUTHORED lists are our naming-gap expansions (§42) and are
labelled as such; they carry no evidential weight.
"""

from __future__ import annotations

import itertools
import re

from operator_parser import parse

CLUSTERS: dict[str, dict] = {
    "gravity_propulsion": {
        "origin": "USER (§06 verbatim)",
        "terms": [
            "gravity control", "gravitational manipulation", "gravity modification", "inertial modification",
            "inertial mass reduction", "field propulsion", "electromagnetic propulsion", "propellantless propulsion",
            "vacuum propulsion", "metric engineering", "spacetime modification", "field effect propulsion",
        ],
    },
    "niobium": {
        "origin": "USER (§06 verbatim)",
        "terms": ["niobium", "columbium", "Nb", "niobium alloy", "niobium-titanium", "niobium superalloy",
                  "superconducting niobium", "refractory alloy", "high-temperature alloy"],
    },
    "corporate_language": {
        "origin": "USER (§46 verbatim)",
        "terms": ["strategic materials", "advanced systems", "novel propulsion", "special programs", "advanced concepts",
                  "emerging technologies", "high-temperature materials", "advanced survivability",
                  "electromagnetic systems", "next-generation platform"],
    },
}

# §42 naming gap: what each discipline would call the gravity/propulsion idea. AUTHORED vectors.
NAMING_GAP: dict[str, dict[str, list[str]]] = {
    "gravity_propulsion": {
        "engineer": ["resonant cavity", "high frequency vibration", "electromagnetic field generator", "microwave cavity thruster"],
        "patent_attorney": ["craft comprising a resonant cavity", "inertial mass reduction device", "B64G1/409"],
        "procurement": ["advanced propulsion concepts", "propulsion technology demonstration"],
        "physicist": ["quantum vacuum polarization", "polarizable vacuum", "vacuum energy", "zero-point energy"],
        "materials_scientist": ["high-temperature superconductor coating", "refractory metal resonator"],
        "marketing": ["revolutionary propulsion", "breakthrough propulsion"],
        "military_program_manager": ["breakthrough propulsion physics", "advanced aerospace threat"],
    },
    "niobium": {
        "engineer": ["Nb-Ti wire", "Nb3Sn", "C-103 alloy"],
        "procurement": ["ferroniobium", "niobium pentoxide"],
        "materials_scientist": ["refractory metal", "superconducting RF cavity"],
        "military_program_manager": ["strategic and critical materials"],
    },
}
NAMING_GAP_ORIGIN = "AUTHORED (§42 expansion; search vectors only)"

# §20: boring engineering around the sensational term. AUTHORED.
BORING_TERMS = {
    "gravity_propulsion": ["power supply", "cooling system", "control system", "sensor", "rotating", "vibration", "capacitor"],
    "niobium": ["sintering", "welding", "coating", "machining", "supply chain"],
}


def _norm(s: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", (s or "").lower()))


def clusters_for(text: str) -> list[str]:
    t = " " + _norm(text) + " "
    hits = []
    for name, c in CLUSTERS.items():
        for term in c["terms"]:
            nt = _norm(term)
            if len(nt) <= 2:
                continue  # "Nb" alone is too short to detect safely
            if f" {nt} " in t:
                hits.append(name)
                break
    return hits


def vectors(cluster: str, include_naming_gap: bool = True, include_boring: bool = False) -> list[dict]:
    out = [{"term": t, "cluster": cluster, "origin": CLUSTERS[cluster]["origin"]} for t in CLUSTERS[cluster]["terms"]]
    if include_naming_gap:
        for disc, terms in NAMING_GAP.get(cluster, {}).items():
            out += [{"term": t, "cluster": cluster, "discipline": disc, "origin": NAMING_GAP_ORIGIN} for t in terms]
    if include_boring:
        out += [{"term": t, "cluster": cluster, "origin": "AUTHORED (§20 boring terms)"} for t in BORING_TERMS.get(cluster, [])]
    return out


def case_variants(term: str) -> list[str]:
    """§34 full scan: exact, lower, upper, title, hyphen/space swaps."""
    v = {term, term.lower(), term.upper(), term.title(), term.replace("-", " "), term.replace(" ", "-")}
    return sorted(x for x in v if x.strip())


def _q(v: str) -> str:
    return f'"{v}"' if " " in v or "-" in v else v


def mutate(query: str, max_variants: int = 12, include_naming_gap: bool = False) -> list[dict]:
    """§05/§39: swap each clause value that belongs to a cluster for every other member of that cluster.

    Operators are preserved exactly; only the matched value changes. Output is
    deterministic and deduplicated; the original query is not repeated.
    """
    p = parse(query)
    raw = p.raw
    variants: list[dict] = []
    seen = {raw}
    for g in p.groups:
        for c in g:
            if c.op not in {"intext", "phrase", "term", "intitle"} or c.negate:
                continue
            for cname in clusters_for(c.value):
                members = [v["term"] for v in vectors(cname, include_naming_gap)]
                for m in members:
                    if _norm(m) == _norm(c.value) or len(_norm(m)) <= 2:
                        continue
                    pattern = re.compile(r'(?i)(' + (c.op + ':' if c.op in {"intext", "intitle"} else '') + r')"?' + re.escape(c.value) + r'"?')
                    new = pattern.sub(lambda mm: (mm.group(1) or "") + _q(m), raw, count=1)
                    if new not in seen:
                        seen.add(new)
                        variants.append({"query": new, "swapped": c.value, "for": m, "cluster": cname})
    return variants[:max_variants]


def tree(target: str) -> dict:
    """§32 BUILD SYNONYM TREE for a target string."""
    out = {}
    for cname in clusters_for(target):
        out[cname] = {
            "user_terms": CLUSTERS[cname]["terms"],
            "naming_gap": NAMING_GAP.get(cname, {}),
            "boring": BORING_TERMS.get(cname, []),
            "origin": {"user_terms": CLUSTERS[cname]["origin"], "naming_gap": NAMING_GAP_ORIGIN, "boring": "AUTHORED (§20)"},
        }
    return out


# ---------------------------------------------------------------- §13 language drift

_TITLE_STOP = {"a", "an", "the", "of", "and", "or", "for", "using", "with", "method", "system", "apparatus", "device", "in", "to", "on"}


def _title_terms(t: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", (t or "").lower()) if w not in _TITLE_STOP and len(w) > 2}


_PLACEHOLDER_ASSIGNEE = re.compile(r"^\s*(individual|individuals|private|none|n/?a|unknown|-)\s*$", re.I)


def terminology_shift(a: dict, b: dict, same_org=None) -> dict | None:
    """§13: same inventors / assignees / classifications / materials while the name changes.

    a, b are parsed patent records (+ optional 'materials' list). Returns a
    CORRELATED TERMINOLOGY SHIFT candidate or None. Never 'CONFIRMED SAME PROGRAM'.
    """
    anchors = []
    inv = set(a.get("inventors") or []) & set(b.get("inventors") or [])
    if inv:
        anchors.append(f"same inventor(s): {sorted(inv)}")
    # Google Patents writes "Individual" (and similar) when there is no assignee: a placeholder, not an organisation.
    # Two unrelated private inventors would otherwise share a "same assignee" anchor (found in the 2026-11-23 live AXIOS run).
    aa = [x for x in a.get("assignee_original") or [] if not _PLACEHOLDER_ASSIGNEE.match(x)]
    ab = [x for x in b.get("assignee_original") or [] if not _PLACEHOLDER_ASSIGNEE.match(x)]
    if same_org and any(same_org(x, y) for x in aa for y in ab):
        anchors.append(f"same assignee (naming variants): {aa[:1]} ~ {ab[:1]}")
    cpc = set(a.get("cpc") or []) & set(b.get("cpc") or [])
    if cpc:
        anchors.append(f"shared CPC: {sorted(cpc)}")
    mats = set(a.get("materials") or []) & set(b.get("materials") or [])
    if mats:
        anchors.append(f"shared materials: {sorted(mats)}")
    ta, tb = _title_terms(a.get("title")), _title_terms(b.get("title"))
    who = bool(inv) or any(x.startswith("same assignee") for x in anchors)
    what = bool(cpc or mats)
    # Need a WHO anchor (inventor or assignee) AND a WHAT anchor (classification or material); CPC+generic
    # material alone is too common in one subclass to suggest drift.
    if not (who and what) or not ta or not tb or ta == tb:
        return None
    da, db = a.get("priority_date") or a.get("filing_date") or "", b.get("priority_date") or b.get("filing_date") or ""
    old, new = (a, b) if da <= db else (b, a)
    return {
        "status": "CORRELATED TERMINOLOGY SHIFT",
        "not": "CONFIRMED SAME PROGRAM (needs a document saying so)",
        "old": {"id": old.get("publication_number"), "title": old.get("title"), "date": min(da, db)},
        "new": {"id": new.get("publication_number"), "title": new.get("title"), "date": max(da, db)},
        "anchors": anchors,
        "dropped_terms": sorted(_title_terms(old.get("title")) - _title_terms(new.get("title"))),
        "new_terms": sorted(_title_terms(new.get("title")) - _title_terms(old.get("title"))),
    }
