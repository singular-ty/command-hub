"""Heuristic motive / who-profits tags. Not accusations; not on-page tracker audits."""

from __future__ import annotations

import re
from urllib.parse import parse_qs, urlparse

from classify import classify_url

AFFILIATE_KEYS = {"tag", "aff", "affiliate", "affid", "utm_campaign", "ref", "referral", "partner", "clickid", "irclickid"}
IDEOLOGICAL_HOSTS = {
    # Small, labeled list — advocacy or identity-first publishers often in these debates.
    # Easy to get wrong; always heuristic.
    "infowars.com", "breitbart.com", "thegatewaypundit.com", "dailystormer.su",
    "wakingtimes.com", "collective-evolution.com", "themindunleashed.com",
    "ancient-origins.net",  # mix of archaeology and fringe packaging
}
INSTITUTIONAL_HINT = {"academic", "primary"}

WHO_PROFITS = {
    "commercial": "Ad inventory, product sales, or marketplace fees.",
    "ad-seo": "Search-click traffic; often ads, affiliates, or media networks.",
    "institutional": "Institutional reputation, funding, or a public-information mandate.",
    "ideological": "Attention, persuasion, or movement funding (heuristic).",
    "parroting": "Whoever originated the copy; later pages may be earning residual traffic.",
    "unknown": "Not enough signal in the URL/title/snippet to guess.",
}


def _affiliate_params(url: str) -> list[str]:
    q = parse_qs(urlparse(url).query)
    return [k for k in q if k.lower() in AFFILIATE_KEYS]


def motive_for(url: str, title: str = "", snippet: str = "") -> dict:
    cred = classify_url(url)
    tags: list[str] = []
    basis: list[str] = list(cred.get("basis") or [])
    if "commercial" in cred.get("tags", []):
        tags.append("commercial")
    aff = _affiliate_params(url)
    if aff:
        tags.append("ad-seo")
        basis.append("affiliate-query-params:" + ",".join(aff))
    if "academic" in cred.get("tags", []) or "primary" in cred.get("tags", []):
        tags.append("institutional")
    host = (cred.get("host") or "")
    reg = cred.get("registrable_host") or ""
    if host in IDEOLOGICAL_HOSTS or reg in IDEOLOGICAL_HOSTS or host.endswith(tuple("." + h for h in IDEOLOGICAL_HOSTS if False)):
        tags.append("ideological")
        basis.append("known-ideological-host")
    elif any(host.endswith("." + h) or host == h for h in IDEOLOGICAL_HOSTS):
        tags.append("ideological")
        basis.append("known-ideological-host")
    if not tags:
        tags.append("unknown")
    # Unique, stable order
    seen = []
    for t in tags:
        if t not in seen:
            seen.append(t)
    primary = seen[0]
    return {
        "motive_tags": seen,
        "who_profits": WHO_PROFITS.get(primary, WHO_PROFITS["unknown"]),
        "basis": basis,
        "heuristic": True,
        "page_fetch_used": False,
    }


def attach_motives(results: list[dict]) -> list[dict]:
    out = []
    for r in results:
        item = dict(r)
        item["motive"] = motive_for(r.get("url") or "", r.get("title") or "", r.get("snippet") or "")
        out.append(item)
    return out


def title_parroting(engine_results: dict[str, list[dict]]) -> list[dict]:
    """Weak parroting signal: near-identical titles on different domains in this run."""
    buckets: dict[str, list[dict]] = {}
    for eng, rows in engine_results.items():
        for r in rows:
            title = re.sub(r"\s+", " ", (r.get("title") or "").strip().lower())
            title = re.sub(r"[^a-z0-9 ]+", "", title)
            if len(title) < 16:
                continue
            buckets.setdefault(title, []).append({"engine": eng, "url": r.get("url"), "title": r.get("title")})
    flags = []
    for title, items in buckets.items():
        domains = {urlparse(i.get("url") or "").hostname or "" for i in items}
        domains.discard("")
        if len(domains) >= 2:
            flags.append({"normalized_title": title, "distinct_domains": sorted(domains), "hits": items, "heuristic": True})
    return flags
