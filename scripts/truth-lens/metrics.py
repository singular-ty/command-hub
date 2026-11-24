"""Ranking-overlap metrics. Unit tests use constructed lists; live runs use real SERPs."""

from __future__ import annotations

import math
from collections import Counter
from typing import Iterable
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

TRACKING_KEYS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "utm_id", "gclid", "gbraid", "wbraid", "fbclid", "mc_cid", "mc_eid",
    "msclkid", "dclid", "yclid", "igshid", "_hsenc", "_hsmi", "ref", "ref_src",
}

# Public suffixes we treat as "the registrable part has two labels" beyond the usual
# (keep this small and honest — not a full PSL).
MULTI_TLDS = (
    "co.uk", "ac.uk", "gov.uk", "org.uk", "co.jp", "ne.jp", "or.jp",
    "com.au", "net.au", "org.au", "co.nz", "ac.nz", "co.za", "com.br",
    "co.in", "ac.in", "com.cn", "edu.au", "gov.au",
)


def canonicalize_url(url: str) -> str:
    if not url:
        return ""
    raw = url.strip()
    if raw.startswith("//"):
        raw = "https:" + raw
    parts = urlparse(raw)
    scheme = (parts.scheme or "https").lower()
    host = (parts.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    path = parts.path or "/"
    if path != "/" and path.endswith("/"):
        path = path[:-1]
    # Drop fragment and tracking query keys; keep other query keys sorted.
    kept = []
    for k, v in parse_qsl(parts.query, keep_blank_values=True):
        if k.lower() in TRACKING_KEYS or k.lower().startswith("utm_"):
            continue
        kept.append((k, v))
    query = urlencode(sorted(kept), doseq=True)
    netloc = host
    try:
        port = parts.port
    except ValueError:  # malformed netloc from an engine (e.g. "host:abc-123"): not a usable URL
        return ""
    if port and port not in (80, 443):
        netloc = f"{host}:{port}"
    return urlunparse((scheme, netloc, path, "", query, ""))


def registrable_host(url: str) -> str:
    host = (urlparse(url if "://" in url else "https://" + url).hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if not host:
        return ""
    for suffix in MULTI_TLDS:
        if host == suffix or host.endswith("." + suffix):
            labels = host[: -(len(suffix) + 1)].split(".")
            head = labels[-1] if labels else ""
            return f"{head}.{suffix}" if head else suffix
    parts = host.split(".")
    if len(parts) >= 2:
        return ".".join(parts[-2:])
    return host


def jaccard(a: Iterable[str], b: Iterable[str]) -> float:
    sa, sb = set(a), set(b)
    if not sa and not sb:
        return 1.0
    union = sa | sb
    if not union:
        return 1.0
    return len(sa & sb) / len(union)


def rbo_extrapolated(list1: list[str], list2: list[str], p: float = 0.9) -> dict:
    """Extrapolated rank-biased overlap (Webber, Moffat & Zobel 2010).

    Returns rbo (extrapolated), rbo_min (observed prefix; lower bound if the
    unevaluated tail has no further overlap), and residual = rbo - rbo_min
    (the tail mass p^k assigned the last observed agreement). Residual is not
    disagreement: identical finite lists still have residual p^len. Lists are
    de-duplicated in order.
    """
    if not 0.0 < p < 1.0:
        raise ValueError("p must be in (0, 1)")
    s = list(dict.fromkeys(list1))
    t = list(dict.fromkeys(list2))
    if not s and not t:
        return {"rbo": 1.0, "rbo_min": 1.0, "residual": 0.0, "p": p, "depth": 0}
    if not s or not t:
        return {"rbo": 0.0, "rbo_min": 0.0, "residual": 0.0, "p": p, "depth": max(len(s), len(t))}

    # Webber et al. §4.2: agreement A_d = |S_:d ∩ T_:d| / d.
    # rbo_min = (1-p) Σ p^{d-1} A_d over observed depths.
    # rbo_ext = rbo_min + A_k * p^k  (unevaluated tail mass assigned last agreement).
    k = max(len(s), len(t))
    ss, ts = set(), set()
    sum_d = 0.0
    x_k = 0
    for d in range(1, k + 1):
        if d <= len(s):
            ss.add(s[d - 1])
        if d <= len(t):
            ts.add(t[d - 1])
        x_k = len(ss & ts)
        sum_d += (x_k / d) * (p ** (d - 1))

    rbo_min = (1 - p) * sum_d

    # Extrapolation (Webber et al., Eq. 32 / commonly used form):
    # (1-p)/p * sum_{d=1}^{k} p^d * A_d   is already rbo_min if written that way.
    # The extrapolation adds agreement assumed to continue from the last prefix:
    # rbo_ext = rbo_min + x_k * p^k / k    (more precisely the paper's term).
    # We use:
    #   rbo_ext = rbo_min + ((x_k / k) * (p ** k))
    # which is the leftover mass (p^k) assigned the last observed agreement.
    # Residual mass is p^k; if last agreement is 1, rbo_ext == rbo_min + p^k.
    rbo_ext = rbo_min + (x_k / k) * (p ** k)
    # Clamp numerical noise.
    rbo_ext = min(1.0, max(0.0, rbo_ext))
    rbo_min = min(1.0, max(0.0, rbo_min))
    residual = max(0.0, rbo_ext - rbo_min)
    return {
        "rbo": round(rbo_ext, 6),
        "rbo_min": round(rbo_min, 6),
        "residual": round(residual, 6),
        "p": p,
        "depth": k,
    }


def domain_diversity(urls: list[str]) -> dict:
    hosts = [registrable_host(u) or canonicalize_url(u) for u in urls]
    n = len(hosts)
    counts = Counter(hosts)
    unique = len(counts)
    if n == 0:
        entropy = 0.0
        ratio = 0.0
    else:
        entropy = -sum((c / n) * math.log2(c / n) for c in counts.values())
        ratio = unique / n
    return {
        "n": n,
        "unique_domains": unique,
        "unique_ratio": round(ratio, 4),
        "shannon_entropy_bits": round(entropy, 4),
        "max_entropy_bits": round(math.log2(n), 4) if n else 0.0,
    }


def buried_vs_top(
    ranks_a: dict[str, int],
    ranks_b: dict[str, int],
    *,
    top: int = 3,
    buried_after: int = 10,
    engine_a: str = "a",
    engine_b: str = "b",
) -> list[dict]:
    """Items in the top `top` of one list that are missing or below `buried_after` on the other."""
    out: list[dict] = []
    for url, rank in ranks_a.items():
        if rank > top:
            continue
        other = ranks_b.get(url)
        if other is None or other > buried_after:
            out.append(
                {
                    "url": url,
                    "in": engine_a,
                    "rank": rank,
                    "other_engine": engine_b,
                    "other_rank": other,
                    "status": "missing" if other is None else "buried",
                }
            )
    for url, rank in ranks_b.items():
        if rank > top:
            continue
        other = ranks_a.get(url)
        if other is None or other > buried_after:
            out.append(
                {
                    "url": url,
                    "in": engine_b,
                    "rank": rank,
                    "other_engine": engine_a,
                    "other_rank": other,
                    "status": "missing" if other is None else "buried",
                }
            )
    return out


def pairwise_metrics(named_lists: dict[str, list[str]], p: float = 0.9) -> dict:
    names = list(named_lists.keys())
    pairs = []
    for i, a in enumerate(names):
        for b in names[i + 1 :]:
            la, lb = named_lists[a], named_lists[b]
            ranks_a = {u: i + 1 for i, u in enumerate(la)}
            ranks_b = {u: i + 1 for i, u in enumerate(lb)}
            pairs.append(
                {
                    "engines": [a, b],
                    "jaccard_all": round(jaccard(la, lb), 4),
                    "jaccard_at_5": round(jaccard(la[:5], lb[:5]), 4),
                    "jaccard_at_10": round(jaccard(la[:10], lb[:10]), 4),
                    "rbo": rbo_extrapolated(la, lb, p=p),
                    "buried_vs_top": buried_vs_top(
                        ranks_a, ranks_b, engine_a=a, engine_b=b
                    ),
                    "shared_urls": sorted(set(la) & set(lb)),
                }
            )
    return {"pairs": pairs}
