"""Heuristic source tags. These are aids, not ground truth."""

from __future__ import annotations

from urllib.parse import urlparse

from metrics import registrable_host

ACADEMIC_HOSTS = {
    "arxiv.org", "export.arxiv.org", "pubmed.ncbi.nlm.nih.gov", "ncbi.nlm.nih.gov",
    "nih.gov", "nlm.nih.gov", "doi.org", "jstor.org", "springer.com", "link.springer.com",
    "nature.com", "science.org", "pnas.org", "ieee.org", "ieeexplore.ieee.org",
    "acm.org", "dl.acm.org", "wiley.com", "onlinelibrary.wiley.com", "sciencedirect.com",
    "elsevier.com", "plos.org", "journals.plos.org", "biorxiv.org", "medrxiv.org",
    "ssrn.com", "researchgate.net", "academia.edu", "openalex.org", "crossref.org",
    "semanticscholar.org", "api.semanticscholar.org", "core.ac.uk", "doaj.org",
    "frontiersin.org", "mdpi.com", "hindawi.com", "sagepub.com", "tandfonline.com",
    "oup.com", "academic.oup.com", "cambridge.org", "aps.org", "aip.org",
    "iop.org", "iopscience.iop.org", "agu.org", "copernicus.org",
    "adsabs.harvard.edu", "ui.adsabs.harvard.edu", "inspirehep.net",
}
PRIMARY_HOSTS = {
    "loc.gov", "archives.gov", "nasa.gov", "noaa.gov", "nist.gov", "usgs.gov",
    "cdc.gov", "epa.gov", "whitehouse.gov", "congress.gov", "senate.gov",
    "europa.eu", "who.int", "un.org", "unesco.org", "iaea.org",
    "britishmuseum.org", "metmuseum.org", "si.edu", "smithsonianmag.com",
}
ENCYCLOPEDIA_HOSTS = {
    "wikipedia.org", "en.wikipedia.org", "wikimedia.org", "wikidata.org",
    "britannica.com", "stanford.edu",  # Stanford Encyclopedia often via plato.stanford.edu
    "plato.stanford.edu", "iep.utm.edu",
}
BLOG_HOSTS = {
    "medium.com", "substack.com", "wordpress.com", "blogspot.com", "blogger.com",
    "tumblr.com", "ghost.io", "hashnode.dev", "dev.to",
}
COMMERCIAL_HOSTS = {
    "amazon.com", "amazon.co.uk", "ebay.com", "etsy.com", "walmart.com",
    "aliexpress.com", "pinterest.com", "facebook.com", "instagram.com",
    "twitter.com", "x.com", "tiktok.com", "youtube.com", "youtu.be",
    "booking.com", "expedia.com", "tripadvisor.com", "airbnb.com",
    "shopify.com", "ebay.co.uk", "target.com", "bestbuy.com",
    "coupon",  # placeholder not used as host
    "outbrain.com", "taboola.com", "doubleclick.net", "googlesyndication.com",
}
# Weak / noisy news bucket — tagged honestly as "news-media" not "primary".
NEWS_HOSTS = {
    "nytimes.com", "washingtonpost.com", "theguardian.com", "bbc.com", "bbc.co.uk",
    "reuters.com", "apnews.com", "cnn.com", "npr.org", "aljazeera.com",
    "forbes.com", "bloomberg.com", "wsj.com", "ft.com", "economist.com",
    "scientificamerican.com", "newscientist.com", "livescience.com",
    "space.com", "nationalgeographic.com",
}


def _host(url: str) -> str:
    return (urlparse(url if "://" in url else "https://" + url).hostname or "").lower()


def _suffix_in(host: str, hosts: set[str]) -> bool:
    if host in hosts:
        return True
    return any(host.endswith("." + h) for h in hosts)


def classify_url(url: str) -> dict:
    host = _host(url)
    reg = registrable_host(url)
    tags = []
    basis = []

    tld = host.split(".")[-1] if host else ""
    # Two-label academic / government TLDs
    if host.endswith(".edu") or host.endswith(".ac.uk") or ".ac." in host or host.endswith(".edu.au"):
        tags.append("academic")
        basis.append("tld/ac-edu")
    if (
        host.endswith(".gov")
        or host.endswith(".gov.uk")
        or host.endswith(".mil")
        or host.endswith(".int")
        or host.endswith(".gov.au")
    ):
        tags.append("primary")
        basis.append("tld/gov")

    if _suffix_in(host, ACADEMIC_HOSTS) or _suffix_in(reg, ACADEMIC_HOSTS):
        if "academic" not in tags:
            tags.append("academic")
        basis.append("known-academic-host")
    if _suffix_in(host, PRIMARY_HOSTS) or _suffix_in(reg, PRIMARY_HOSTS):
        if "primary" not in tags:
            tags.append("primary")
        basis.append("known-official-host")
    if _suffix_in(host, ENCYCLOPEDIA_HOSTS) or _suffix_in(reg, ENCYCLOPEDIA_HOSTS):
        tags.append("encyclopedia")
        basis.append("known-encyclopedia-host")
    if _suffix_in(host, BLOG_HOSTS) or _suffix_in(reg, BLOG_HOSTS) or "blogspot." in host:
        tags.append("blog")
        basis.append("known-blog-host")
    if _suffix_in(host, NEWS_HOSTS) or _suffix_in(reg, NEWS_HOSTS):
        tags.append("news-media")
        basis.append("known-news-host")
    if _suffix_in(host, COMMERCIAL_HOSTS) or _suffix_in(reg, COMMERCIAL_HOSTS):
        tags.append("commercial")
        basis.append("known-commercial-host")

    if tld in {"shop", "store"} and "commercial" not in tags:
        tags.append("commercial")
        basis.append("tld/shop")

    if not tags:
        tags.append("unknown")
        basis.append("no-heuristic-match")

    return {
        "url": url,
        "host": host,
        "registrable_host": reg,
        "tags": tags,
        "basis": basis,
        "heuristic": True,
    }


def summarize(results: list[dict]) -> dict:
    """results items may already include is_ad and url."""
    counts: dict[str, int] = {}
    commercial = 0
    ads = 0
    classified = []
    for r in results:
        info = classify_url(r.get("url") or "")
        if r.get("is_ad"):
            ads += 1
            if "commercial" not in info["tags"]:
                info["tags"].append("commercial")
            info["basis"].append("engine-marked-ad")
        if "commercial" in info["tags"]:
            commercial += 1
        for t in info["tags"]:
            counts[t] = counts.get(t, 0) + 1
        classified.append({**r, "credibility": info})
    n = len(results) or 1
    return {
        "n": len(results),
        "tag_counts": counts,
        "engine_marked_ads": ads,
        "commercial_or_ad_share": round(commercial / n, 4) if results else 0.0,
        "ad_share_engine_marked": round(ads / n, 4) if results else 0.0,
        "results": classified,
    }
