"""Search adapters. Official APIs first; HTML only when robots allow; challenges are not solved."""

from __future__ import annotations

import os
import time
from typing import Callable, Optional
from urllib.parse import urlencode, urljoin, urlparse, parse_qs, unquote

from bs4 import BeautifulSoup

from session import (
    DEFAULT_GAP_SECONDS,
    DEFAULT_UA,
    PUBLIC_KEY_GAP_SECONDS,
    EgressBlockedError,
    new_compartment,
    new_session,
    request,
    resolve_egress,
    resolve_profile,
)
from robots import allowed as robots_allowed

# Engines that returned an anomaly/captcha page. We do not retry with a different UA.


def _now_iso() -> str:
    # Local (America/New_York on this box) plus UTC offset from the system clock.
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _empty_record(engine: str, kind: str, status: str, reason: str, **extra) -> dict:
    rec = {
        "engine": engine,
        "kind": kind,
        "status": status,
        "reason": reason,
        "http_status": None,
        "latency_ms": None,
        "results": [],
        "ads_count": 0,
        "fetched_at": _now_iso(),
        "endpoint": None,
        "session": None,
    }
    rec.update(extra)
    return rec


def _session_meta(egress: dict, ua: str, compartment: dict | None = None) -> dict:
    meta = {
        "cookies_sent": False,
        "cookie_jar": "rejected",
        "user_agent": ua,
        "egress_mode": egress.get("mode"),
        "egress_route": egress.get("route"),
        "egress_exit_region": egress.get("exit_region"),
        "egress_exit_class": egress.get("exit_class"),
        "egress_proxy_scheme": egress.get("proxy_scheme"),
    }
    if compartment:
        meta["compartment_id"] = compartment.get("compartment_id")
        meta["profile_id"] = compartment.get("profile_id")
        meta["viewport_recorded_locally"] = compartment.get("viewport")
        meta["uuid_sent_to_engine"] = False
    return meta


def _open_session(ua: str, egress: dict, profile: dict | None = None) -> tuple:
    """One new compartment, one new session. Caller must close the session."""
    comp = new_compartment(profile)
    sess = new_session(ua or comp["user_agent"], egress, comp)
    return sess, comp


def _normalize_result(rank: int, url: str, title: str = "", snippet: str = "", is_ad: bool = False, extra: Optional[dict] = None) -> dict:
    item = {
        "rank": rank,
        "url": url,
        "title": (title or "").strip(),
        "snippet": (snippet or "").strip(),
        "is_ad": bool(is_ad),
    }
    if extra:
        item["extra"] = extra
    return item


# ----- adapters ----------------------------------------------------------

def _get_env(name: str) -> str:
    return (os.environ.get(name) or "").strip()


def search_marginalia(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "web_index"
    comp = None  # set when a session is opened; early skips have no compartment
    key = _get_env("MARGINALIA_API_KEY") or "public"
    # Documented API: https://about.marginalia-search.com/article/api/
    url = "https://api2.marginalia-search.com/search?" + urlencode({"query": query, "count": min(count, 100)})
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        gap = PUBLIC_KEY_GAP_SECONDS if key == "public" else DEFAULT_GAP_SECONDS
        resp = request(sess, "GET", url, gap=gap, headers={"API-Key": key, "Accept": "application/json"})
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("marginalia", kind, "error", f"request failed: {exc}", session=_session_meta(egress, ua, comp), endpoint="https://api2.marginalia-search.com/search")
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record(
        "marginalia",
        kind,
        "ok" if resp.ok else "error",
        "ok" if resp.ok else (resp.text[:200] or f"HTTP {resp.status_code}"),
        http_status=resp.status_code,
        latency_ms=latency,
        session=_session_meta(egress, ua, comp),
        endpoint="https://api2.marginalia-search.com/search",
        license_note="Marginalia public/free key results are typically CC-BY-NC-SA 4.0; see their API docs.",
        api_key_source="MARGINALIA_API_KEY" if _get_env("MARGINALIA_API_KEY") else "documented-public",
    )
    if not resp.ok:
        return rec
    try:
        data = resp.json()
    except Exception as exc:  # noqa: BLE001
        rec["status"] = "error"
        rec["reason"] = f"non-JSON response: {exc}"
        return rec
    rec["license"] = data.get("license")
    results = []
    for i, row in enumerate(data.get("results") or [], start=1):
        results.append(
            _normalize_result(
                i,
                row.get("url") or "",
                row.get("title") or "",
                row.get("description") or row.get("snippet") or "",
                extra={k: row[k] for k in ("quality", "format", "details") if k in row},
            )
        )
    rec["results"] = results
    if not results:
        rec["status"] = "ok"
        rec["reason"] = "empty result list (engine returned no hits)"
    return rec


def search_brave(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "web_index"
    comp = None  # set when a session is opened; early skips have no compartment
    key = _get_env("BRAVE_SEARCH_API_KEY")
    endpoint = "https://api.search.brave.com/res/v1/web/search"
    if not key:
        return _empty_record("brave", kind, "skipped", "BRAVE_SEARCH_API_KEY not set; official API required (HTML not scraped)", endpoint=endpoint)
    url = endpoint + "?" + urlencode({"q": query, "count": min(count, 20), "offset": 0, "spellcheck": 0})
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(
            sess,
            "GET",
            url,
            headers={"X-Subscription-Token": key, "Accept": "application/json"},
        )
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("brave", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("brave", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200] or rec["reason"]
        return rec
    data = resp.json()
    results = []
    ads = 0
    for i, row in enumerate((data.get("web") or {}).get("results") or [], start=1):
        results.append(_normalize_result(i, row.get("url") or "", row.get("title") or "", row.get("description") or ""))
    # Brave may also return a separate ads object; count it, do not mix into organic ranks.
    ad_rows = (data.get("ads") or {}).get("results") if isinstance(data.get("ads"), dict) else data.get("ads")
    if isinstance(ad_rows, list):
        ads = len(ad_rows)
    rec["results"] = results
    rec["ads_count"] = ads
    return rec


def search_mojeek(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "web_index"
    comp = None  # set when a session is opened; early skips have no compartment
    key = _get_env("MOJEEK_API_KEY")
    endpoint = "https://api.mojeek.com/search"
    if not key:
        return _empty_record("mojeek", kind, "skipped", "MOJEEK_API_KEY not set; official API required (HTML not scraped)", endpoint=endpoint)
    # Key travels as a query param per Mojeek docs; do not log the URL with the key.
    params = {"q": query, "api_key": key, "fmt": "json", "t": min(count, 50)}
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(sess, "GET", endpoint, params=params)
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("mojeek", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("mojeek", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200]
        return rec
    data = resp.json()
    # Typical shape: response.results or results
    rows = (
        (data.get("response") or {}).get("results")
        or data.get("results")
        or []
    )
    rec["results"] = [
        _normalize_result(i, r.get("url") or r.get("u") or "", r.get("title") or r.get("t") or "", r.get("desc") or r.get("d") or "")
        for i, r in enumerate(rows, start=1)
    ]
    return rec


def search_bing(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "web_index"
    comp = None  # set when a session is opened; early skips have no compartment
    key = _get_env("BING_SEARCH_API_KEY") or _get_env("AZURE_BING_SEARCH_KEY")
    endpoint = "https://api.bing.microsoft.com/v7.0/search"
    if not key:
        return _empty_record("bing", kind, "skipped", "BING_SEARCH_API_KEY not set; official API required (HTML not scraped)", endpoint=endpoint)
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(
            sess,
            "GET",
            endpoint,
            params={"q": query, "count": min(count, 50), "mkt": "en-US", "textDecorations": "false"},
            headers={"Ocp-Apim-Subscription-Key": key, "Accept": "application/json"},
        )
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("bing", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("bing", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200]
        return rec
    data = resp.json()
    rows = (data.get("webPages") or {}).get("value") or []
    rec["results"] = [
        _normalize_result(i, r.get("url") or "", r.get("name") or "", r.get("snippet") or "")
        for i, r in enumerate(rows, start=1)
    ]
    rec["ads_count"] = len((data.get("ads") or {}).get("value") or [])
    return rec


def search_searxng(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "aggregator"
    comp = None  # set when a session is opened; early skips have no compartment
    base = _get_env("SEARXNG_URL").rstrip("/")
    if not base:
        return _empty_record("searxng", kind, "skipped", "SEARXNG_URL not set; only a self-hosted instance is used (no public shared instances)")
    endpoint = base + "/search"
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(sess, "GET", endpoint, params={"q": query, "format": "json", "language": "en", "pageno": 1})
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("searxng", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("searxng", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200]
        return rec
    data = resp.json()
    rows = (data.get("results") or [])[:count]
    rec["results"] = [
        _normalize_result(i, r.get("url") or "", r.get("title") or "", r.get("content") or "", extra={"engine": r.get("engine")})
        for i, r in enumerate(rows, start=1)
    ]
    return rec


def _looks_like_ddg_challenge(html: str, status: int) -> Optional[str]:
    low = html.lower()
    if status == 202 or "anomaly-modal" in low or "unfortunately, bots use duckduckgo" in low:
        return "DuckDuckGo returned a bot/anomaly challenge; not solved (no captcha bypass, no UA rotation)"
    if "anomaly.js" in low and "challenge-form" in low:
        return "DuckDuckGo returned a challenge form; not solved"
    return None


def search_ddg_html(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    """html.duckduckgo.com — robots.txt on this host allows /. Challenges are recorded, not bypassed.

    duckduckgo.com/robots.txt disallows /html and /lite on the apex host; we do not request those paths.
    """
    kind = "web_index"
    comp = None  # set when a session is opened; early skips have no compartment
    endpoint = "https://html.duckduckgo.com/html/"
    rec_base = dict(endpoint=endpoint)
    ok, why = robots_allowed(endpoint, ua, egress)
    if not ok:
        return _empty_record("ddg_html", kind, "skipped", why, **rec_base)
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        # GET is the public search URL; we do not POST through a challenge form.
        resp = request(sess, "GET", endpoint, params={"q": query}, headers={"Accept": "text/html"})
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("ddg_html", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    html = resp.text or ""
    sess.close()
    challenge = _looks_like_ddg_challenge(html, resp.status_code)
    if challenge:
        return _empty_record(
            "ddg_html",
            kind,
            "blocked",
            challenge,
            http_status=resp.status_code,
            latency_ms=latency,
            session=_session_meta(egress, ua, comp),
            endpoint=endpoint,
        )
    rec = _empty_record("ddg_html", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = f"HTTP {resp.status_code}"
        return rec
    soup = BeautifulSoup(html, "html.parser")
    results = []
    ads = 0
    # Organic links use a.result__a; ads often sit in .result--ad / .badge--ad
    nodes = soup.select("div.result") or soup.select("a.result__a")
    seen = set()
    if soup.select("div.result"):
        for div in soup.select("div.result"):
            is_ad = "result--ad" in (div.get("class") or []) or bool(div.select(".badge--ad, .result__badge--ad"))
            a = div.select_one("a.result__a")
            if not a or not a.get("href"):
                continue
            href = _ddg_unwrap(a.get("href"), endpoint)
            if not href or href in seen:
                continue
            seen.add(href)
            if is_ad:
                ads += 1
            snippet_el = div.select_one("a.result__snippet") or div.select_one(".result__snippet")
            if not is_ad:
                results.append(_normalize_result(len(results) + 1, href, a.get_text(" ", strip=True), snippet_el.get_text(" ", strip=True) if snippet_el else "", is_ad=False))
            if len(results) >= count:
                break
    else:
        for a in soup.select("a.result__a"):
            href = _ddg_unwrap(a.get("href"), endpoint)
            if not href or href in seen:
                continue
            seen.add(href)
            results.append(_normalize_result(len(results) + 1, href, a.get_text(" ", strip=True), ""))
            if len(results) >= count:
                break
    rec["results"] = results
    rec["ads_count"] = ads
    if not results:
        rec["status"] = "error"
        rec["reason"] = "HTML fetched but no recognizable result links (page structure may have changed); not treated as an empty SERP"
    return rec


def _ddg_unwrap(href: str, base: str) -> str:
    if not href:
        return ""
    href = urljoin(base, href)
    parts = urlparse(href)
    # DDG lite sometimes wraps outbound links as //duckduckgo.com/l/?uddg=<encoded>
    if "uddg" in parse_qs(parts.query):
        return unquote(parse_qs(parts.query)["uddg"][0])
    if parts.path == "/l/" and "uddg" in parse_qs(parts.query):
        return unquote(parse_qs(parts.query)["uddg"][0])
    return href


def search_wikipedia(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "encyclopedia"
    comp = None  # set when a session is opened; early skips have no compartment
    endpoint = "https://en.wikipedia.org/w/api.php"
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        # list=search is full-text (official MediaWiki API). OpenSearch is
        # title-prefix and often returns an empty list for multi-word research queries.
        resp = request(
            sess,
            "GET",
            endpoint,
            params={
                "action": "query",
                "list": "search",
                "srsearch": query,
                "srlimit": min(count, 20),
                "srnamespace": 0,
                "srprop": "snippet|size|wordcount|timestamp",
                "format": "json",
            },
            headers={"Accept": "application/json"},
            gap=1.5,
        )
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("wikipedia", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("wikipedia", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200]
        return rec
    try:
        data = resp.json()
    except Exception as exc:  # noqa: BLE001
        rec["status"] = "error"
        rec["reason"] = f"non-JSON response: {exc}"
        return rec
    from urllib.parse import quote
    rows = ((data.get("query") or {}).get("search") or [])[:count]
    results = []
    for i, row in enumerate(rows, start=1):
        title = row.get("title") or ""
        snippet = (row.get("snippet") or "").replace("<span class=\"searchmatch\">", "").replace("</span>", "")
        url = "https://en.wikipedia.org/wiki/" + quote(title.replace(" ", "_"))
        results.append(_normalize_result(i, url, title, snippet, extra={"pageid": row.get("pageid"), "wordcount": row.get("wordcount")}))
    rec["results"] = results
    rec["totalhits"] = ((data.get("query") or {}).get("searchinfo") or {}).get("totalhits")
    if not rec["results"]:
        rec["reason"] = "empty result list (no Wikipedia search hits)"
    return rec


def search_openalex(query: str, count: int, egress: dict, ua: str, profile: Optional[dict] = None) -> dict:
    kind = "academic_index"
    comp = None  # set when a session is opened; early skips have no compartment
    endpoint = "https://api.openalex.org/works"
    # OpenAlex asks for a mailto in UA when possible; we do not invent an email.
    # A polite descriptive UA is already set. Optional OPENALEX_API_KEY raises quota.
    params = {"search": query, "per_page": min(count, 50), "select": "id,doi,title,display_name,primary_location,publication_year,type"}
    key = _get_env("OPENALEX_API_KEY")
    if key:
        params["api_key"] = key
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(sess, "GET", endpoint, params=params, headers={"Accept": "application/json"}, gap=1.5)
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("openalex", kind, "error", f"request failed: {exc}", endpoint=endpoint, session=_session_meta(egress, ua, comp))
    latency = int((time.monotonic() - t0) * 1000)
    sess.close()
    rec = _empty_record("openalex", kind, "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=latency, session=_session_meta(egress, ua, comp), endpoint=endpoint)
    if not resp.ok:
        rec["reason"] = (resp.text or "")[:200]
        return rec
    data = resp.json()
    results = []
    for i, row in enumerate(data.get("results") or [], start=1):
        loc = row.get("primary_location") or {}
        landing = (loc.get("landing_page_url") if isinstance(loc, dict) else None) or ""
        doi = row.get("doi") or ""
        url = landing or doi or row.get("id") or ""
        title = row.get("display_name") or row.get("title") or ""
        year = row.get("publication_year")
        results.append(_normalize_result(i, url, title, f"{year or ''} {row.get('type') or ''}".strip(), extra={"openalex_id": row.get("id"), "doi": doi, "year": year}))
    rec["results"] = results
    rec["meta_count"] = (data.get("meta") or {}).get("count")
    if not results:
        rec["reason"] = "empty result list (no OpenAlex works)"
    return rec


ADAPTERS: dict[str, Callable[[str, int, dict, str], dict]] = {
    "marginalia": search_marginalia,
    "brave": search_brave,
    "mojeek": search_mojeek,
    "bing": search_bing,
    "searxng": search_searxng,
    "ddg_html": search_ddg_html,
    "wikipedia": search_wikipedia,
    "openalex": search_openalex,
}

DEFAULT_ENGINES = list(ADAPTERS.keys())


def fan_out(
    query: str,
    count: int,
    engines: Optional[list[str]] = None,
    user_agent: Optional[str] = None,
    profile: Optional[dict] = None,
    egress: Optional[dict] = None,
) -> dict:
    prof = profile or resolve_profile()
    ua = user_agent or prof["user_agent"]
    try:
        eg = egress or resolve_egress()
    except EgressBlockedError as exc:
        return {
            "query": query,
            "count": count,
            "fetched_at": _now_iso(),
            "profile": {"id": prof["id"]},
            "egress_error": str(exc),
            "engines": [],
        }
    wanted = engines or DEFAULT_ENGINES
    records = []
    for name in wanted:
        fn = ADAPTERS.get(name)
        if not fn:
            records.append(_empty_record(name, "unknown", "skipped", f"no adapter named {name!r}"))
            continue
        records.append(fn(query, count, eg, ua, prof))
    egress_pub = {
        "mode": eg["mode"],
        "route": eg["route"],
        "exit_region": eg.get("exit_region"),
        "exit_class": eg.get("exit_class"),
        "proxy_scheme": eg.get("proxy_scheme"),
        # proxy URL / credentials deliberately omitted
    }
    return {
        "query": query,
        "count": count,
        "fetched_at": _now_iso(),
        "egress": egress_pub,
        "profile": {"id": prof["id"], "notes": prof.get("notes"), "viewport_local": prof.get("viewport")},
        "user_agent": ua,
        "engines": records,
    }
