"""'What should exist?' expectations checked against collected data (S3v3n Method §02, §03, §24, §25, §44, §45, §47).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Every finding is EXPECTED / OBSERVED / STATUS with the search scope that was
actually covered. Absence is reported as ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN
and NOT_LOCATED_IN_CURRENT_SEARCH — never DOES_NOT_EXIST unless a source
establishes it. Expectations are general heuristics, not claims about the target.
"""

from __future__ import annotations

from datetime import date

from evidence import absence_finding


def _years(d: str):
    try:
        return int(str(d)[:4])
    except (TypeError, ValueError):
        return None


def patent_expectations(rec: dict, ctx: dict) -> list[dict]:
    """rec = parsed patent record; ctx = what else the hunt collected:
    {wayback: {closest?}, usaspending: [...], inventor_other_patents: [...], openalex_hits: {...}, searched: [...]}"""
    out = []
    pub = rec.get("publication_number", "?")
    scope = ctx.get("searched") or []

    def present(expected, observed, evidence):
        out.append({"expected": expected, "observed": observed, "status": ["PRESENT"], "location_status": "LOCATED", "evidence": evidence, "entity": pub})

    def absent(expected, observed, searched, why_expected):
        f = absence_finding(expected, observed, searched)
        f.update(entity=pub, why_expected=why_expected)
        out.append(f)

    countries = {c.get("country") for c in rec.get("country_status") or [] if c.get("country")}
    fam = rec.get("family") or []
    if len(countries) > 1:
        present("Patent family contains foreign equivalents.", f"Countries: {sorted(countries)}", "country_status")
    else:
        absent("Patent family should contain foreign equivalents.",
               f"Family on the patent page lists only {sorted(countries) or ['?']}: {[f['publication_number'] for f in fam] or 'no other members'}.",
               ["patents.google.com family / countryStatus table"],
               "Inventions with commercial or strategic value are often filed in several jurisdictions (heuristic).")
    if rec.get("cited_patents") or rec.get("family_to_family_cited"):
        present("Patent cites prior patents.", f"{len(rec.get('cited_patents') or [])} patent citations", "backwardReferences")
    else:
        absent("Patent should cite earlier patents (prior art).",
               f"0 patent citations on the page; {len(rec.get('non_patent_citations') or [])} non-patent citations instead.",
               ["patents.google.com citations table"], "Most granted US patents cite at least one earlier patent (heuristic; examiners add them).")
    if rec.get("cited_by") or rec.get("cited_by_family"):
        present("Later work cites the patent.", f"{len(rec.get('cited_by') or [])} citing + {len(rec.get('cited_by_family') or [])} family-to-family", "forwardReferences")
    else:
        absent("Later patents should cite it if the field built on it.", "No citing patents listed.", ["patents.google.com cited-by"], "§45 citation gap")
    inv = rec.get("inventors") or []
    other = ctx.get("inventor_other_patents") or []
    if inv and other:
        present("Inventor has other patents (a trail).", f"{len(other)} other publications located: {other[:6]}", "inventor pivot")
    elif inv and "inventor_other_patents" in ctx:
        absent("Inventor should have other patents or publications.", "None located in current search.", ctx.get("inventor_searched") or [], "§08 people leave trails")
    if ctx.get("inventor_papers") is not None:
        n = ctx["inventor_papers"]
        if n:
            present("Inventor has publications indexed.", f"{n} OpenAlex works matched inventor name", "openalex")
        else:
            absent("Inventor should have publications indexed.", "0 OpenAlex works matched.", ["OpenAlex author/works search"], "§08")
    wb = ctx.get("wayback") or {}
    if wb.get("closest") or wb.get("neighbours"):
        present("An archived copy of the patent page exists.", f"closest {((wb.get('closest') or {}).get('timestamp'))}; {len(wb.get('neighbours') or [])} listed captures", "wayback")
    elif "wayback" in ctx:
        absent("The patent page should have been archived.", "No Wayback capture returned.", ["web.archive.org available + CDX"], "§47 old internet")
    assignees = (rec.get("assignee_original") or []) + (rec.get("assignee_current") or [])
    if ctx.get("usaspending") is not None:
        n = sum(len(r.get("results") or []) for r in ctx["usaspending"])
        q = [r.get("query") for r in ctx["usaspending"]]
        if n:
            present("A funding/procurement trace matches the target terms.", f"{n} USAspending awards for {q}", "usaspending")
        else:
            absent("If the work was externally funded, a contract/grant trace should match its terms.",
                   f"0 USAspending awards for {q}.", ["USAspending spending_by_award (FY2008+ only)"],
                   "§11 money leaves traces; in-house agency work may not.")
    # §44 timeline gaps between consecutive dated events.
    dates = sorted({d for d in [rec.get("priority_date"), rec.get("filing_date"), rec.get("publication_date")] + [e.get("date") for e in rec.get("legal_events") or []] if d})
    for a, b in zip(dates, dates[1:]):
        ya, yb = _years(a), _years(b)
        if ya and yb and yb - ya >= 3:
            out.append({"expected": "Continuous activity between dated events (temporal gap check §44).",
                        "observed": f"No recorded event on the patent page between {a} and {b} ({yb - ya} years).",
                        "status": ["ABSENCE_OBSERVED", "SIGNIFICANCE_UNKNOWN"], "location_status": "NOT_LOCATED_IN_CURRENT_SEARCH",
                        "searched": ["patents.google.com legal events"], "entity": pub, "why_expected": "time gaps are negative space (§44)"})
    return out


def split(findings: list[dict]) -> dict:
    return {
        "NEGATIVE_SPACE_FINDINGS": [f for f in findings if "PRESENT" not in f["status"]],
        "PRESENT_AS_EXPECTED": [f for f in findings if "PRESENT" in f["status"]],
    }


# ---- AXIOS kernel §5 / §26: make absence actionable. These are generic, source-type explanations
# from the kernel itself — not claims about what happened to this target.
GENERIC_EXPLANATIONS = ["search/indexing limitation", "abandoned filing", "jurisdiction difference",
                        "no foreign filing", "inaccessible record"]
_NEXT = [
    ("foreign", ["Espacenet family search (worldwide.espacenet.com) for the publication number",
                 "WIPO PATENTSCOPE national-phase search"]),
    ("cite", ["USPTO Patent Public Search (ppubs.uspto.gov) cited-reference field", "Lens.org citation graph"]),
    ("funding", ["SAM.gov / FPDS contract search (needs SAM key)", "Grants.gov / agency SBIR award search"]),
    ("contract", ["SAM.gov / FPDS contract search (needs SAM key)", "agency FOIA reading room"]),
    ("inventor", ["ORCID / OpenAlex author search with affiliation", "DTIC author search"]),
    ("publication", ["OpenAlex / Google Scholar author search", "DTIC technical reports"]),
    ("archiv", ["Wayback CDX for the canonical URL and the PDF URL", "archive.today lookup"]),
    ("gap", ["USPTO Patent Center file wrapper (transaction history) for the gap years", "assignment database (assignment.uspto.gov)"]),
]


def explanations_for(f: dict) -> list[str]:
    e = (f.get("expected") or "").lower()
    out = list(GENERIC_EXPLANATIONS[:1])  # indexing limitation always applies
    if "foreign" in e or "family" in e:
        out += ["abandoned filing", "jurisdiction difference", "no foreign filing"]
    if "archiv" in e or "record" in e or "funding" in e or "contract" in e:
        out += ["inaccessible record"]
    if "funded" in e or "funding" in e:
        out += ["in-house / classified funding not in public award data"]
    return out


def next_searches_for(f: dict) -> list[str]:
    e = ((f.get("expected") or "") + " " + (f.get("why_expected") or "")).lower()
    out = []
    for key, qs in _NEXT:
        if key in e:
            out += [q for q in qs if q not in out]
    return out or ["widen scope: a source type not yet checked (kernel §5)"]


def unknown_fields(f: dict) -> dict:
    """Kernel §26 fields for a negative-space finding (no speculation: everything comes from the finding)."""
    return {"expected_role": f.get("expected", ""), "why_expected": f.get("why_expected", ""),
            "what_missing": f.get("observed", ""), "searches_run": list(f.get("searched") or []),
            "possible_explanations": explanations_for(f), "next_searches": next_searches_for(f)}
