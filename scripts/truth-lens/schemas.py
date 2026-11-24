"""AXIOS kernel field schemas: patent / person / corporate / materials / money / timeline modes (§12–§17).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Each mode fills its kernel field list ONLY from collected data (parsed records, graph
nodes/edges). A field with no data says NOT LOCATED and names the source that would be
needed — it is never guessed.
"""

from __future__ import annotations

import re

NL = "NOT LOCATED IN CURRENT SEARCH"

PATENT_FIELDS = ("TITLE", "APPLICATION NUMBER", "PUBLICATION NUMBER", "PRIORITY DATE", "FILING DATE", "INVENTOR", "ASSIGNEE",
                 "CURRENT ASSIGNEE", "CPC CLASSIFICATION", "IPC CLASSIFICATION", "CITATIONS", "CITED BY", "PATENT FAMILY",
                 "LEGAL STATUS", "FOREIGN EQUIVALENTS", "CLAIMS", "ABSTRACT", "KEY FIGURES")
PERSON_FIELDS = ("NAME", "ALIASES / INITIALS", "EMPLOYMENT HISTORY", "EDUCATION", "PATENTS", "PUBLICATIONS", "CO-AUTHORS",
                 "CO-INVENTORS", "BOARDS", "CONSULTING", "GRANTS", "CONFERENCES", "PROGRAM ASSOCIATIONS", "DATES")
CORPORATE_FIELDS = ("LEGAL NAME", "FORMER NAMES", "PARENT", "SUBSIDIARIES", "AFFILIATES", "ACQUISITIONS", "SPINOFFS",
                    "JOINT VENTURES", "REGISTERED ADDRESS", "EXECUTIVES", "BOARD OVERLAP", "PATENT ASSIGNEES", "GOV CONTRACTS",
                    "GRANTS", "SUPPLIERS", "DATES")
MATERIAL_CHAIN = ("SOURCE", "PROCESSOR", "SUPPLIER", "MANUFACTURER", "COMPONENT", "PATENT", "APPLICATION")
MONEY_CHAIN = ("FUNDER", "RECIPIENT", "PROGRAM", "CONTRACT", "PEOPLE", "TECHNOLOGY")
MONEY_SOURCES = ("SBIR", "STTR", "DARPA", "DOE", "DoD", "NASA", "NSF", "university grants", "procurement", "acquisitions",
                 "venture funding", "licensing", "joint ventures", "SEC filings")
TIMELINE_EVENTS = ("company formation", "patent priority", "patent filing", "publication", "grant", "contract", "hire", "departure",
                   "acquisition", "rename", "program announcement", "program closure", "domain creation", "webpage revision",
                   "document removal")
# §14: never call something a shell company without evidence.
SAFE_CORPORATE_LABELS = ("OWNERSHIP STRUCTURE UNCLEAR", "POSSIBLE INTERMEDIARY", "CORPORATE RELATIONSHIP UNDER REVIEW")
UNSAFE_CORPORATE_LABELS = re.compile(r"\b(shell\s+compan(y|ies)|front\s+compan(y|ies)|cut-?out)\b", re.I)


def _nl(why: str) -> str:
    return f"{NL} ({why})"


def patent_mode(rec: dict) -> dict:
    """§12 fields from a pivots.parse_google_patent record."""
    us = (rec.get("publication_number") or "")[:2]
    fam = [f["publication_number"] for f in rec.get("family") or [] if f.get("publication_number")]
    foreign = [p for p in fam if p[:2] and p[:2] != us] + [c["country"] for c in rec.get("country_status") or [] if c.get("country") and c["country"] != us]
    v = {
        "TITLE": rec.get("title"), "APPLICATION NUMBER": rec.get("application_number"), "PUBLICATION NUMBER": rec.get("publication_number"),
        "PRIORITY DATE": rec.get("priority_date"), "FILING DATE": rec.get("filing_date"), "INVENTOR": rec.get("inventors"),
        "ASSIGNEE": rec.get("assignee_original"), "CURRENT ASSIGNEE": rec.get("assignee_current"), "CPC CLASSIFICATION": rec.get("cpc"),
        "IPC CLASSIFICATION": rec.get("ipc") or _nl("Google Patents page lists CPC only; IPC needs Espacenet/WIPO"),
        "CITATIONS": [c["publication_number"] for c in rec.get("cited_patents") or []] + [f"NPL: {n['text'][:100]}" for n in rec.get("non_patent_citations") or []],
        "CITED BY": [c["publication_number"] for c in (rec.get("cited_by") or []) + (rec.get("cited_by_family") or [])],
        "PATENT FAMILY": fam, "LEGAL STATUS": rec.get("legal_status"),
        "FOREIGN EQUIVALENTS": sorted(set(foreign)) or _nl("family/countryStatus table on the fetched page lists no non-US member"),
        "CLAIMS": (f"{rec.get('claims_count')} claims; " if rec.get("claims_count") else "") + (rec.get("claims_excerpt") or "")[:400],
        "ABSTRACT": rec.get("abstract"),
        "KEY FIGURES": {"figure_images": len(rec.get("figures") or []), "pdf": rec.get("pdf") or ""} if rec.get("figures") or rec.get("pdf") else _nl("no figure images on the fetched page"),
    }
    return {k: (v[k] if v[k] not in (None, "", [], {}) else _nl("field empty on the fetched page")) for k in PATENT_FIELDS}


def patent_tree(g, pub: str) -> list[str]:
    """§12 connection tree (PATENT A ├── INVENTOR B …) from graph edges; each line keeps its WHY + source."""
    pn = f"patent:{pub.lower()}"
    if pn not in g.nodes:
        return [f"{pub}: not in graph"]
    lines = [pub]
    cpcs = {e["to"] for e in g.edges if e["from"] == pn and e["relation"] == "classified_as"}
    rel = [e for e in g.edges if pn in (e["from"], e["to"]) and e["relation"] != "classified_as"]
    for e in rel:
        other = g.nodes[e["to"] if e["from"] == pn else e["from"]]
        lines.append(f"├── {e['relation']} {other['type']} {other['name']}  [why: {e['why']}; src {e['source']}; {e['date']}; {e['evidence_class']}]")
    shared = {}
    for e in g.edges:
        if e["relation"] == "classified_as" and e["to"] in cpcs and e["from"] != pn:
            shared.setdefault(e["from"], []).append(g.nodes[e["to"]]["name"])
    for other, cs in sorted(shared.items()):
        lines.append(f"├── shares CPC {cs} with PATENT {g.nodes[other]['name']}  [why: both pages list the class]")
    for c in sorted(cpcs):
        lines.append(f"├── classified_as {g.nodes[c]['name']}")
    if len(lines) > 1:
        lines[-1] = lines[-1].replace("├──", "└──", 1)
    return lines


def person_mode(g, nid: str, openalex_count: int | None = None) -> dict:
    n = g.nodes[nid]
    pats = [g.nodes[e["to"]]["name"] for e in g.edges if e["from"] == nid and e["relation"] == "inventor_of"]
    pat_ids = {f"patent:{p.lower()}" for p in pats}
    co = sorted({g.nodes[e["from"]]["name"] for e in g.edges if e["relation"] == "inventor_of" and e["to"] in pat_ids and e["from"] != nid})
    needs_cv = _nl("needs a CV / ORCID / LinkedIn-type source; none fetched (Method §08 PARTIAL)")
    return {"NAME": n["name"], "ALIASES / INITIALS": n["known_names"][1:] or _nl("only one spelling seen"), "EMPLOYMENT HISTORY": needs_cv,
            "EDUCATION": needs_cv, "PATENTS": pats or _nl("no inventor_of edge"),
            "PUBLICATIONS": (f"{openalex_count} OpenAlex works matched the name (name match only; same-name risk §20)" if openalex_count is not None
                             else _nl("OpenAlex author search not answered this run")),
            "CO-AUTHORS": _nl("needs per-paper author lists"), "CO-INVENTORS": co or _nl("sole inventor on fetched patents"),
            "BOARDS": needs_cv, "CONSULTING": needs_cv, "GRANTS": _nl("no award names this person"), "CONFERENCES": needs_cv,
            "PROGRAM ASSOCIATIONS": _nl("no fetched source names a program"), "DATES": n["dates"] or _nl("no dated attribute")}


def corporate_mode(g, nid: str) -> dict:
    n = g.nodes[nid]
    pats = sorted({g.nodes[e["from"]]["name"] for e in g.edges if e["to"] == nid and e["relation"] in ("original_assignee", "current_assignee", "assignment_recorded")})
    contracts = sorted({x["name"] for x in g.nodes.values() if x["type"] == "CONTRACT" and str(x["attrs"].get("recipient", "")).casefold() == n["name"].casefold()})
    reg = _nl("needs a corporate registry (OpenCorporates token / state SOS); not fetched")
    return {"LEGAL NAME": n["name"], "FORMER NAMES": n["known_names"][1:] or _nl("no other name seen"), "PARENT": reg, "SUBSIDIARIES": reg,
            "AFFILIATES": reg, "ACQUISITIONS": reg, "SPINOFFS": reg, "JOINT VENTURES": reg, "REGISTERED ADDRESS": reg, "EXECUTIVES": reg,
            "BOARD OVERLAP": reg, "PATENT ASSIGNEES": pats or _nl("no assignee edge"),
            "GOV CONTRACTS": contracts or _nl("no USAspending award names this recipient"), "GRANTS": _nl("SBIR/grants search blocked or empty"),
            "SUPPLIERS": _nl("needs trade/customs data"), "DATES": n["dates"] or _nl("no dated attribute"),
            "LABEL": "CORPORATE RELATIONSHIP UNDER REVIEW" if n["type"] == "COMPANY" else n["type"]}


def corporate_label(label: str, evidence_source_ids: list[str] | None = None) -> str:
    """§14: 'shell company' (and similar) only with cited evidence; otherwise a safe label is required."""
    if UNSAFE_CORPORATE_LABELS.search(label or "") and not evidence_source_ids:
        raise ValueError(f"{label!r} needs cited evidence (§14); use one of {SAFE_CORPORATE_LABELS}")
    return label


def material_mode(g) -> list[dict]:
    """§15 chain per material in the graph; stages without a sourced node stay UNKNOWN."""
    out = []
    for m in [n for n in g.nodes.values() if n["type"] == "MATERIAL"]:
        pats = [g.nodes[e["from"]]["name"] for e in g.edges if e["to"] == m["id"] and e["relation"] == "names_material"]
        unknown = [g.nodes[e["to"]] for e in g.edges if e["from"] == m["id"] and g.nodes[e["to"]]["type"] == "UNKNOWN"]
        chain = {s: "UNKNOWN_NODE" for s in MATERIAL_CHAIN}
        chain["PATENT"] = pats or "UNKNOWN_NODE"
        out.append({"MATERIAL": m["name"], "CHAIN": chain, "unknown_nodes": len(unknown) or sum(1 for n in g.nodes.values() if n["type"] == "UNKNOWN" and n.get("near") == m["id"]),
                    "note": "correlation surface only; not proof of continuity (§15)"})
    return out


def money_mode(g, money_runs: list[dict]) -> dict:
    """§16: FUNDER → RECIPIENT → PROGRAM → CONTRACT → PEOPLE → TECHNOLOGY, only from fetched award records."""
    chains = []
    for c in [n for n in g.nodes.values() if n["type"] == "CONTRACT"]:
        a = c["attrs"]
        chains.append({"FUNDER": a.get("agency") or NL, "RECIPIENT": a.get("recipient") or NL, "PROGRAM": _nl("award record names no program"),
                       "CONTRACT": c["name"], "PEOPLE": _nl("award record names no people"), "TECHNOLOGY": _nl("no edge to the target; keyword match only"),
                       "amount": a.get("amount"), "start": c["dates"].get("start")})
    return {"sources_queried": [{"source": r.get("source"), "status": r.get("status"), "n": len(r.get("results") or []), "reason": r.get("reason", "")} for r in money_runs],
            "not_queried": [m for m in MONEY_SOURCES if m not in ("SBIR", "procurement", "SEC filings")],
            "chains": chains, "note": "Money validates relationships; it does not validate motive (§16)."}


def _year(d: str):
    m = re.match(r"(\d{4})", str(d or ""))
    return int(m.group(1)) if m else None


def timeline_mode(g, gap_years: int = 3) -> dict:
    tl = g.timeline()
    gaps = []
    ys = [(e["date"], _year(e["date"])) for e in tl if _year(e["date"])]
    for (da, ya), (db, yb) in zip(ys, ys[1:]):
        if yb - ya >= gap_years:
            gaps.append({"from": da, "to": db, "years": yb - ya, "status": "ABSENCE_OBSERVED / SIGNIFICANCE_UNKNOWN"})
    return {"events": tl, "temporal_gaps": gaps, "tracked_event_types": TIMELINE_EVENTS}
