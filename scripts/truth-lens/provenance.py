"""Independent-provenance counting and source quality (S3v3n Method §14, §30).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

"A blog quoting a news article quoting a press release is ONE source chain."
Sources are collapsed into chains when they are near-duplicate text, share
the same normalised title (syndication), or cite the same outbound origin
(e.g. one press release). Count chains, not links.
"""

from __future__ import annotations

import re
from typing import Iterable
from urllib.parse import urlparse

from metrics import canonicalize_url, registrable_host

PRIMARY, STRONG_SECONDARY, WEAKER = "PRIMARY", "STRONG_SECONDARY", "WEAKER"

# §30, kept small and explicit. Host lists are routing hints, not verdicts.
PRIMARY_HOSTS = {
    "patents.google.com", "uspto.gov", "ppubs.uspto.gov", "patentimages.storage.googleapis.com",
    "sec.gov", "usaspending.gov", "sam.gov", "sbir.gov", "courtlistener.com", "pacer.gov",
    "federalregister.gov", "govinfo.gov", "ntrs.nasa.gov", "osti.gov", "dtic.mil", "apps.dtic.mil",
    "worldwide.espacenet.com", "patentscope.wipo.int", "doi.org", "arxiv.org",
}
STRONG_SECONDARY_HOSTS = {
    "nature.com", "science.org", "ieee.org", "aip.org", "aps.org", "iop.org", "sciencedirect.com",
    "springer.com", "wiley.com", "reuters.com", "apnews.com", "nytimes.com", "washingtonpost.com",
    "thewarzone.com", "twz.com", "spectrum.ieee.org", "scientificamerican.com", "newscientist.com",
    "aviationweek.com", "openalex.org", "wikipedia.org",
}
WEAK_HOSTS = {
    "reddit.com", "facebook.com", "x.com", "twitter.com", "youtube.com", "medium.com", "substack.com",
    "quora.com", "tiktok.com", "instagram.com", "pinterest.com", "rumble.com", "blogspot.com",
    "wordpress.com", "4chan.org",
}
PRIMARY_KINDS = {"patent", "court_filing", "sec_filing", "contract", "grant", "paper", "company_filing", "archive_primary"}
GENERIC_CITATION_HOSTS = {"google.com", "wikipedia.org", "doi.org", "twitter.com", "x.com", "facebook.com", "youtube.com", "linkedin.com"}


def quality(url: str = "", kind: str = "") -> str:
    """Rough §30 rank. Archive copies inherit the quality of the archived URL."""
    if kind in PRIMARY_KINDS:
        return PRIMARY
    u = url or ""
    m = re.match(r"https?://web\.archive\.org/web/\d+[a-z_]*/(.+)", u)
    if m:
        inner = m.group(1)
        return quality(inner if "://" in inner else "https://" + inner, kind)
    host = (urlparse(u).hostname or "").lower().removeprefix("www.")
    reg = registrable_host(u)
    for h in (host, reg):
        if h in PRIMARY_HOSTS:
            return PRIMARY
    if host.endswith((".gov", ".mil")):
        return PRIMARY
    for h in (host, reg):
        if h in STRONG_SECONDARY_HOSTS:
            return STRONG_SECONDARY
    if host.endswith(".edu") or host.endswith(".ac.uk"):
        return STRONG_SECONDARY
    return WEAKER


def _host(url: str) -> str:
    """Exact host (www. stripped): google.com is generic, patents.google.com is not."""
    return (urlparse(url).hostname or "").lower().removeprefix("www.")


def _shingles(text: str, k: int = 5) -> set:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    return {" ".join(words[i : i + k]) for i in range(max(0, len(words) - k + 1))}


def text_similarity(a: str, b: str, k: int = 5) -> float:
    sa, sb = _shingles(a, k), _shingles(b, k)
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def _norm_title(t: str) -> str:
    t = re.sub(r"\s+[-|–—]\s+[^-|–—]{2,40}$", "", (t or "").strip())  # drop " - Publisher"
    return " ".join(re.findall(r"[a-z0-9]+", t.lower()))


class _UF:
    def __init__(self, n: int) -> None:
        self.p = list(range(n))

    def find(self, x: int) -> int:
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


def chains(sources: Iterable[dict], dup_threshold: float = 0.6) -> list[dict]:
    """Collapse copy chains. Each source: {id, url, title?, text?, cites?: [urls], date?, kind?}.

    Returns chains: {root, members, reasons, quality} where quality is the best
    member quality (a primary document inside a chain makes the chain primary).
    """
    src = list(sources)
    uf = _UF(len(src))
    reasons: dict[tuple, str] = {}
    canon = [canonicalize_url(s.get("url") or "") for s in src]
    titles = [_norm_title(s.get("title") or "") for s in src]
    cites = [{canonicalize_url(c) for c in (s.get("cites") or []) if _host(c) not in GENERIC_CITATION_HOSTS} for s in src]
    for i in range(len(src)):
        for j in range(i + 1, len(src)):
            why = None
            if canon[i] and canon[i] == canon[j]:
                why = "same canonical URL"
            elif canon[j] in cites[i] or canon[i] in cites[j]:
                why = "one cites the other"
            elif cites[i] & cites[j]:
                why = "shared outbound origin: " + sorted(cites[i] & cites[j])[0]
            elif titles[i] and len(titles[i]) > 20 and titles[i] == titles[j]:
                why = "same normalised title (syndication)"
            else:
                sim = text_similarity(src[i].get("text") or "", src[j].get("text") or "")
                if sim >= dup_threshold:
                    why = f"near-duplicate text (shingle J={sim:.2f})"
            if why:
                uf.union(i, j)
                reasons[(i, j)] = why
    groups: dict[int, list[int]] = {}
    for i in range(len(src)):
        groups.setdefault(uf.find(i), []).append(i)
    rank = {PRIMARY: 0, STRONG_SECONDARY: 1, WEAKER: 2}
    out = []
    for root, members in groups.items():
        quals = [quality(src[m].get("url") or "", src[m].get("kind") or "") for m in members]
        best = min(quals, key=lambda q: rank[q])
        # Root = earliest dated member, else the highest-quality one.
        dated = [m for m in members if src[m].get("date")]
        r = min(dated, key=lambda m: src[m]["date"]) if dated else members[quals.index(best)]
        out.append({
            "root": src[r].get("id") or src[r].get("url"),
            "members": [src[m].get("id") or src[m].get("url") for m in members],
            "reasons": sorted({v for (a, b), v in reasons.items() if a in members and b in members}),
            "quality": best,
        })
    return out


def independent_counts(sources: Iterable[dict]) -> dict:
    ch = chains(sources)
    return {
        "links": sum(len(c["members"]) for c in ch),
        "independent_chains": len(ch),
        PRIMARY: sum(1 for c in ch if c["quality"] == PRIMARY),
        STRONG_SECONDARY: sum(1 for c in ch if c["quality"] == STRONG_SECONDARY),
        WEAKER: sum(1 for c in ch if c["quality"] == WEAKER),
        "chains": ch,
    }
