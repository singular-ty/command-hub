"""Pivot planner and structured-source adapters (S3v3n Method §07–§11, §21–§23, §39).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Adapters (legal, public, rate-limited, honest UA; blocks are recorded, not evaded):

  google_patents   patents.google.com/patent/<pub>/en (robots.txt allows /patent/).
                   On 403/429/503 falls back to the Wayback id_ copy (archive.org,
                   not the origin). Parsed by parse_google_patent().
  usaspending      api.usaspending.gov spending_by_award (free, no key).
  sec_edgar_fts    efts.sec.gov full-text search. SEC fair-access policy wants a
                   contact e-mail in the UA: set SEC_CONTACT_EMAIL (skipped if unset).
  sbir             api.www.sbir.gov public awards API (free; recorded as blocked when it 403s).
  opencorporates   needs OPENCORPORATES_API_TOKEN (listed; skipped without it).
  patentsview      needs PATENTSVIEW_API_KEY (listed; skipped without it).
"""

from __future__ import annotations

import os
import re
import time
from typing import Optional

PATENT_RE = re.compile(r"\b(US|EP|WO|CN|JP|DE|GB|FR|KR|CA|AU)\s?(\d{4,12})\s?([ABCUSTE]\d?)\b")

# §10 materials lexicon (USER list) + niobium cluster (USER §06) + common refractory metals (AUTHORED).
MATERIALS = [
    "niobium", "columbium", "titanium", "high-entropy alloy", "ceramic", "metamaterial", "superconductor",
    "superconducting", "rare-earth", "carbon composite", "coating", "tungsten", "tantalum", "molybdenum",
    "superalloy", "graphene", "boron nitride", "silicon carbide",
]

MONEY_SOURCES = [
    {"name": "USAspending.gov", "covers": "DoD/NASA/DOE contracts & grants (FY2008+ via API)", "adapter": "usaspending", "access": "free public API"},
    {"name": "SEC EDGAR full-text search", "covers": "SEC filings 2001+", "adapter": "sec_edgar_fts", "access": "free; contact e-mail in UA (SEC_CONTACT_EMAIL)"},
    {"name": "SBIR.gov awards", "covers": "SBIR/STTR", "adapter": "sbir", "access": "free public API (may 403)"},
    {"name": "OpenCorporates", "covers": "company registry / officers / ownership", "adapter": "opencorporates", "access": "API token required"},
    {"name": "PatentsView", "covers": "USPTO patents, inventors, assignees", "adapter": "patentsview", "access": "API key required"},
    {"name": "DARPA / DOE / NASA award pages", "covers": "program announcements", "adapter": None, "access": "PLANNED: surfaced via USAspending awarding-agency filter"},
]


def _ua() -> str:
    from session import DEFAULT_UA

    return DEFAULT_UA


# ---------------------------------------------------------------- Google Patents (parse is offline-testable)

# Register placeholders, not people (e.g. DE "gleich Anmelder" = inventor same as applicant).
_PLACEHOLDER_INVENTOR = re.compile(r"(?i)\b(gleich\s+anmelder|anmelder\s*=\s*erfinder|same as applicant|inventor\s+same)\b")


def _txt(el) -> str:
    return " ".join(el.get_text(" ", strip=True).split()) if el is not None else ""


def parse_google_patent(html: str, url: str = "") -> dict:
    from bs4 import BeautifulSoup

    s = BeautifulSoup(html, "html.parser")

    def meta(name, scheme=None):
        out = []
        for m in s.find_all("meta", attrs={"name": name}):
            if scheme is None or m.get("scheme") == scheme:
                out.append(" ".join((m.get("content") or "").split()))
        return out

    def ip(name):
        return [_txt(x) for x in s.select(f'[itemprop="{name}"]')]

    def first(name):
        v = ip(name)
        return v[0] if v else ""

    def rows(name):
        out, seen = [], set()
        for tr in s.select(f'tr[itemprop="{name}"]'):
            pub = _txt(tr.select_one('[itemprop="publicationNumber"]'))
            if not pub or pub in seen:
                continue
            seen.add(pub)
            out.append({
                "publication_number": pub,
                "priority_date": _txt(tr.select_one('[itemprop="priorityDate"]')),
                "publication_date": _txt(tr.select_one('[itemprop="publicationDate"]')),
                "assignee": _txt(tr.select_one('[itemprop="assigneeOriginal"]')),
                "title": _txt(tr.select_one('[itemprop="title"]')),
                "examiner_cited": bool(tr.select_one('[itemprop="examinerCited"]')),
            })
        return out

    events = []
    for tr in s.select('tr[itemprop="legalEvents"]'):
        attrs = {_txt(p.select_one('[itemprop="label"]')): _txt(p.select_one('[itemprop="value"]')) for p in tr.select('[itemprop="attributes"]')}
        events.append({"date": _txt(tr.select_one('[itemprop="date"]')), "code": _txt(tr.select_one('[itemprop="code"]')),
                       "title": _txt(tr.select_one('[itemprop="title"]')), "attributes": attrs})
    timeline = []
    for dd in s.select('dd[itemprop="events"]'):
        timeline.append({"date": _txt(dd.select_one('[itemprop="date"]')), "text": _txt(dd)})
    codes = [c for c in ip("Code") if c]
    leaf = [c for c in codes if not any(o != c and o.startswith(c) for o in codes)]
    family = [{"publication_number": _txt(tr.select_one('[itemprop="publicationNumber"]')), "publication_date": _txt(tr.select_one('[itemprop="publicationDate"]'))} for tr in s.select('tr[itemprop="docdbFamily"]')]
    countries = []
    for tr in s.select('tr[itemprop="countryStatus"]'):
        countries.append({"country": _txt(tr.select_one('[itemprop="countryCode"]')), "count": _txt(tr.select_one('[itemprop="num"]'))})
    npl = [{"text": _txt(tr)} for tr in s.select('tr[itemprop="detailedNonPatentLiterature"]')]
    if not npl:
        npl = [{"text": t} for t in meta("citation_reference")]
    desc = _txt(s.select_one('section[itemprop="description"]'))
    claims = _txt(s.select_one('section[itemprop="claims"]'))
    abstract = _txt(s.select_one('section[itemprop="abstract"]'))
    pub = first("publicationNumber") or (meta("citation_patent_number") or [""])[0].replace(":", "")
    return {
        "url": url,
        "publication_number": pub,
        "title": (meta("DC.title") or [""])[0],
        "application_number": first("applicationNumber"),
        "inventors": [n for n in (meta("DC.contributor", "inventor") or ip("inventor")) if not _PLACEHOLDER_INVENTOR.search(n)],
        "assignee_original": sorted(set(x for x in s.select('dd [itemprop="assigneeOriginal"], dd[itemprop="assigneeOriginal"]') and [_txt(x) for x in s.select('dd[itemprop="assigneeOriginal"]')] or [])) or meta("DC.contributor", "assignee"),
        "assignee_current": [_txt(x) for x in s.select('dd[itemprop="assigneeCurrent"]')],
        "filing_date": first("filingDate"),
        "priority_date": first("priorityDate"),
        "publication_date": first("publicationDate"),
        "legal_status": first("legalStatusIfi") or first("legalStatus"),
        "expiration": first("expiration"),
        "cpc": leaf,
        "cited_patents": rows("backwardReferencesOrig") + [r for r in rows("backwardReferences") if r["publication_number"] not in {x["publication_number"] for x in rows("backwardReferencesOrig")}],
        "family_to_family_cited": rows("backwardReferencesFamily"),
        "cited_by": rows("forwardReferencesOrig") + [r for r in rows("forwardReferences") if r["publication_number"] not in {x["publication_number"] for x in rows("forwardReferencesOrig")}],
        "cited_by_family": rows("forwardReferencesFamily"),
        "non_patent_citations": npl,
        "family": family,
        "country_status": countries,
        "also_published_as": ip("directAssociations"),
        "legal_events": events,
        "events": timeline,
        "abstract": abstract,
        # kernel §12 extras (2026-11-23). Google Patents pages carry CPC only; IPC is not on the page → left empty, reported NOT LOCATED.
        "ipc": [],
        "claims_count": (re.search(r"Claims\s*\(\s*(\d+)\s*\)", claims) or [None, None])[1],
        "claims_excerpt": claims[:600],
        "figures": [m.get("content") or "" for li in s.select('li[itemprop="images"]') for m in li.select('meta[itemprop="full"]')]
                   or [img.get("src") or "" for li in s.select('li[itemprop="images"]') for img in li.select('img[itemprop="thumbnail"]')],
        "pdf": (s.select_one('a[itemprop="pdfLink"]') or {}).get("href", "") if s.select_one('a[itemprop="pdfLink"]') else "",
        "text_chars": len(desc) + len(claims),
        "_text": " ".join([abstract, desc, claims]),
    }


def _decode(r) -> str:
    """requests defaults text/* without a charset to ISO-8859-1, which garbles UTF-8 pages (CN/JP inventor names).
    Prefer a declared charset; otherwise try UTF-8 strictly, then fall back to requests' guess."""
    ct = (r.headers.get("content-type") or "").lower()
    if "charset=" in ct:
        return r.text
    try:
        return r.content.decode("utf-8")
    except UnicodeDecodeError:
        return r.text


def fetch_google_patent(pub: str, egress: dict, ua: Optional[str] = None, gap: float = 6.0) -> dict:
    """Fetch + parse one patent page. Returns {status, via, record?, html?, reason, http_status}."""
    from opsources import _get, _open_session, request  # noqa: F401
    from robots import allowed

    ua = ua or _ua()
    url = f"https://patents.google.com/patent/{pub}/en"
    ok, why = allowed(url, ua, egress)
    out = {"publication_number": pub, "url": url, "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    html, status = None, None
    if ok:
        sess, _ = _open_session(ua, egress, None)
        try:
            r = request(sess, "GET", url, gap=gap, timeout=40, retries_on_429=1)
            status = r.status_code
            if r.ok:
                html = _decode(r)
                out.update(status="ok", via="live (robots.txt allows /patent/)", http_status=status)
        except Exception as exc:  # noqa: BLE001
            out["reason"] = f"fetch failed: {exc}"
        finally:
            sess.close()
    else:
        out["reason"] = f"robots: {why}"
    if html is None:
        # Archive fallback: archive.org copy, never a retry against the origin under another identity.
        snap = _latest_snapshot(url, ua, egress)
        if snap:
            sess, _ = _open_session(ua, egress, None)
            try:
                r = _get(sess, f"https://web.archive.org/web/{snap}id_/{url}", gap=3.0, timeout=60)  # transport-error retry only
                if r.ok:
                    html = _decode(r)
                    out.update(status="ok", via=f"wayback id_ {snap} (origin HTTP {status})", archive_ts=snap)
            except Exception as exc:  # noqa: BLE001
                out["reason"] = (out.get("reason", "") + f"; wayback failed: {exc}").strip("; ")
            finally:
                sess.close()
    if html is None:
        # Last resort: our own earlier capture (fixtures/), labelled with its capture date and hash.
        local = local_capture(pub)
        if local:
            html = local["html"]
            out.update(status="ok", via=f"local capture {local['captured']} (own live fetch, sha256 {local['sha256'][:16]}…; live now: {out.get('reason') or status})",
                       local_capture=local["path"])
    if html is None:
        out.setdefault("status", "blocked" if status in {403, 429, 503} else "error")
        out["http_status"] = status
        out.setdefault("reason", f"HTTP {status}")
        return out
    out["html"] = html
    out["record"] = parse_google_patent(html, url)
    return out


def local_capture(pub: str) -> Optional[dict]:
    """Find a page we captured ourselves earlier: fixtures/google_patents_<PUB>_<YYYY-MM-DD>.html.gz."""
    import gzip
    import hashlib
    from pathlib import Path

    hits = sorted((Path(__file__).parent / "fixtures").glob(f"google_patents_{pub}_*.html.gz"))
    if not hits:
        return None
    p = hits[-1]
    raw = gzip.open(p, "rb").read()
    return {"path": str(p), "captured": p.name.rsplit("_", 1)[-1].split(".")[0], "html": raw.decode("utf-8", "replace"),
            "sha256": hashlib.sha256(raw).hexdigest()}


def _latest_snapshot(url: str, ua: str, egress: dict) -> Optional[str]:
    from opsources import WAYBACK_CDX, _get, _open_session

    sess, _ = _open_session(ua, egress, None)
    try:
        r = _get(sess, WAYBACK_CDX, params={"url": url, "output": "json", "limit": "-1", "fl": "timestamp", "filter": "statuscode:200"}, gap=3.0, timeout=45)
        rows = r.json() if r.ok and r.text.strip() else []
        return rows[1][0] if len(rows) > 1 else None
    except Exception:  # noqa: BLE001
        return None
    finally:
        sess.close()


# ---------------------------------------------------------------- money adapters (§11)

def usaspending(keywords: list[str], egress: dict, limit: int = 10, award_types=("A", "B", "C", "D")) -> dict:
    from opsources import _open_session, request

    endpoint = "https://api.usaspending.gov/api/v2/search/spending_by_award/"
    body = {
        "filters": {"keywords": keywords, "award_type_codes": list(award_types),
                    "time_period": [{"start_date": "2007-10-01", "end_date": time.strftime("%Y-%m-%d")}]},
        "fields": ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Awarding Sub Agency", "Start Date", "End Date", "Description"],
        "limit": limit, "page": 1, "sort": "Award Amount", "order": "desc",
    }
    sess, _ = _open_session(_ua(), egress, None)
    try:
        r = request(sess, "POST", endpoint, json=body, gap=2.0, timeout=60, headers={"Content-Type": "application/json", "Accept": "application/json"})
    except Exception as exc:  # noqa: BLE001
        return {"source": "usaspending", "status": "error", "reason": str(exc), "query": keywords, "results": []}
    finally:
        sess.close()
    rec = {"source": "usaspending", "status": "ok" if r.ok else ("blocked" if r.status_code in {403, 429} else "error"),
           "http_status": r.status_code, "query": keywords, "endpoint": endpoint, "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    if not r.ok:
        rec["reason"] = (r.text or "")[:200]
        rec["results"] = []
        return rec
    d = r.json()
    rec["results"] = d.get("results") or []
    rec["messages"] = d.get("messages") or []
    return rec


def sec_edgar_fts(q: str, egress: dict, forms: str = "") -> dict:
    from opsources import _open_session, request

    email = os.environ.get("SEC_CONTACT_EMAIL", "").strip()
    endpoint = "https://efts.sec.gov/LATEST/search-index"
    if not email:
        return {"source": "sec_edgar_fts", "status": "skipped", "reason": "SEC_CONTACT_EMAIL not set (SEC fair-access policy wants a contact in the UA)", "query": q, "results": []}
    ua = f"TruthLens/0.1 research (contact: {email})"
    sess, _ = _open_session(ua, egress, None)
    try:
        params = {"q": q}
        if forms:
            params["forms"] = forms
        r = request(sess, "GET", endpoint, params=params, gap=1.5, timeout=40)
    except Exception as exc:  # noqa: BLE001
        return {"source": "sec_edgar_fts", "status": "error", "reason": str(exc), "query": q, "results": []}
    finally:
        sess.close()
    rec = {"source": "sec_edgar_fts", "status": "ok" if r.ok else ("blocked" if r.status_code in {403, 429} else "error"), "http_status": r.status_code, "query": q, "endpoint": endpoint, "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    if not r.ok:
        rec["results"] = []
        rec["reason"] = (r.text or "")[:200]
        return rec
    d = r.json()
    hits = (d.get("hits") or {}).get("hits") or []
    rec["total"] = ((d.get("hits") or {}).get("total") or {}).get("value")
    rec["results"] = [{"id": h.get("_id"), "form": (h.get("_source") or {}).get("form"), "file_date": (h.get("_source") or {}).get("file_date"),
                       "entity": ((h.get("_source") or {}).get("display_names") or [""])[0]} for h in hits[:20]]
    return rec


def sbir(keyword: str, egress: dict, rows: int = 10) -> dict:
    from opsources import _open_session, request

    endpoint = "https://api.www.sbir.gov/public/api/awards"
    sess, _ = _open_session(_ua(), egress, None)
    try:
        r = request(sess, "GET", endpoint, params={"keyword": keyword, "rows": rows}, gap=2.0, timeout=40, retries_on_429=1)
    except Exception as exc:  # noqa: BLE001
        return {"source": "sbir", "status": "error", "reason": str(exc), "query": keyword, "results": []}
    finally:
        sess.close()
    rec = {"source": "sbir", "status": "ok" if r.ok else ("blocked" if r.status_code in {403, 429} else "error"), "http_status": r.status_code, "query": keyword, "endpoint": endpoint, "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%S%z")}
    if not r.ok:
        rec["reason"] = f"HTTP {r.status_code}: {(r.text or '')[:120]} (recorded; not retried under another identity)"
        rec["results"] = []
        return rec
    try:
        rec["results"] = r.json() if isinstance(r.json(), list) else (r.json().get("results") or [])
    except ValueError:
        rec["results"] = []
    return rec


def opencorporates(q: str, egress: dict) -> dict:
    tok = os.environ.get("OPENCORPORATES_API_TOKEN", "")
    if not tok:
        return {"source": "opencorporates", "status": "skipped", "reason": "OPENCORPORATES_API_TOKEN not set (API now requires a token)", "query": q, "results": []}
    from opsources import _open_session, request

    sess, _ = _open_session(_ua(), egress, None)
    try:
        r = request(sess, "GET", "https://api.opencorporates.com/v0.4/companies/search", params={"q": q, "api_token": tok}, gap=2.0)
    finally:
        sess.close()
    return {"source": "opencorporates", "status": "ok" if r.ok else "error", "http_status": r.status_code, "query": q,
            "results": ((r.json().get("results") or {}).get("companies") or []) if r.ok else []}


# ---------------------------------------------------------------- planner (§07, §08, §21–§23, §39)

def extract_patent_numbers(text: str) -> list[str]:
    out = []
    for m in PATENT_RE.finditer(text or ""):
        out.append(f"{m.group(1)}{m.group(2)}{m.group(3)}")
    return list(dict.fromkeys(out))


def extract_materials(text: str) -> list[dict]:
    t = (text or "").lower()
    found = []
    for m in MATERIALS:
        n = len(re.findall(r"\b" + re.escape(m) + r"s?\b", t))
        if n:
            found.append({"material": m, "mentions": n})
    return found


def is_agency(name: str) -> bool:
    return bool(re.search(r"\b(department of|united states|navy|army|air force|nasa|darpa|national|secretary|government)\b", name or "", re.I))


def plan(record: dict) -> list[dict]:
    """Next pivots from a parsed patent record. Each pivot says where it came from and why."""
    pivots: list[dict] = []
    pub = record.get("publication_number") or ""

    def add(kind, query, reason, source="opsearch"):
        pivots.append({"kind": kind, "query": query, "reason": reason, "from": pub, "via": source})

    inv = record.get("inventors") or []
    for name in inv:
        q = f'"{name}"'
        for suffix, why in [("patent", "§22 inventor pivot"), ("site:patents.google.com", "§22 other patents"),
                            ("aerospace", "§22"), ("university", "§08 education/affiliation"), ("DARPA", "§22 funding"),
                            ("publication", "§08 publications")]:
            add("inventor", f"{q} {suffix}", why)
    if len(inv) > 1:
        for a in inv:
            for b in inv:
                if a < b:
                    add("co_inventor", f'"{a}" "{b}"', "§07 co-inventors")
    for a in sorted(set((record.get("assignee_original") or []) + (record.get("assignee_current") or []))):
        if is_agency(a):
            add("agency", f'"{a}" "{record.get("title", "")[:60]}"', "§07 assignee is a government agency → program pivot")
            add("funding", a, "§11 USAspending awarding-agency keyword", source="usaspending")
        else:
            for s, why in [("parent company", "§21"), ("subsidiary", "§21"), ("acquisition", "§21/§43"), ("contracts", "§11")]:
                add("company", f'"{a}" {s}', why)
            add("funding", a, "§11 contracts by recipient", source="usaspending")
    for c in record.get("cited_patents") or []:
        add("citation_back", c["publication_number"], "§23 backward citation", source="google_patents")
    for c in record.get("cited_by") or []:
        add("citation_fwd", c["publication_number"], "§23 forward citation", source="google_patents")
    for f in record.get("family") or []:
        add("family", f["publication_number"], "§09 family member", source="google_patents")
    for c in (record.get("cpc") or [])[:3]:
        add("classification", f'site:patents.google.com "{c}"', "§38 search the classification")
    for n in (record.get("non_patent_citations") or [])[:6]:
        title = n["text"][:120]
        add("npl_citation", title, "§23 non-patent citation → paper", source="openalex")
    for m in extract_materials(record.get("_text") or ""):
        add("material", f'"{m["material"]}" "{record.get("title", "")[:50]}"', f"§10 material in text ({m['mentions']} mentions)")
    return pivots


MATERIAL_CHAIN = ["RAW MATERIAL", "MINE / SOURCE", "PROCESSOR", "SUPPLIER", "MANUFACTURER", "COMPONENT", "PATENT", "PROGRAM / APPLICATION"]


def material_chain(g, material: str, patent_nid: str, source_id: str, date: str, mentions: int) -> list[str]:
    """§10: RAW MATERIAL … PATENT. Only the observed link (material named in patent text) is an edge;
    every intermediate stage is an UNKNOWN NODE to hunt, never a guess."""
    mid = g.add_entity("MATERIAL", material, source_id=source_id, state="DOCUMENTED")
    g.try_edge(patent_nid, mid, "names_material", why=f"patent text names '{material}' ({mentions} mentions)", source_id=source_id, date=date, evidence_class="DOCUMENTED")
    unknowns = []
    for stage in MATERIAL_CHAIN[1:6]:
        unknowns.append(g.add_unknown(
            mid, f"{stage} for {material} used in {g.nodes[patent_nid]['name']}?", side=stage,
            expected_role=f"{stage} in the {material} supply chain (kernel §15)",
            why_expected=f"the patent text names {material}; physical material has to come from somewhere (§10/§15 chain)",
            what_missing=f"any sourced {stage.lower()} for this material",
            searches_run=[], possible_explanations=["no public trade/customs data", "patent is a design, never built", "search/indexing limitation"],
            next_searches=[f'"{material}" supplier "{g.nodes[patent_nid]["attrs"].get("title") or g.nodes[patent_nid]["name"]}"',
                           "trade/customs import records (no free API; PLANNED)"]))
    return unknowns
