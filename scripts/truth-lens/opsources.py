"""Source adapters for the operator engine (opsearch).

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

Each adapter takes a ParsedQuery and returns (record, native_ops) where
native_ops lists the operator-group keys this source was *asked* to enforce
server-side. Whatever the source claims, opsearch re-applies every operator
locally afterwards — native support is an optimisation, never trusted.

Legal posture: official APIs and public archive indexes only. No CAPTCHA
solving, no identity rotation after a block, no UA disguise. A block is a
data point (status=blocked) and the host is backed off.
"""

from __future__ import annotations

import gzip
import io
import json
import os
import re
import time
from typing import Optional
from urllib.parse import urlparse

from engines import (
    _empty_record,
    _get_env,
    _normalize_result,
    _open_session,
    _session_meta,
    search_brave,
    search_marginalia,
    search_openalex,
    search_searxng_engine,
    search_wikipedia,
    searxng_upstreams_from_env,
)
from operator_parser import ParsedQuery
from session import request
from verifier import group_key

CC_INDEX = "https://index.commoncrawl.org"
CC_DATA = "https://data.commoncrawl.org"
WAYBACK_CDX = "https://web.archive.org/cdx/search/cdx"
WAYBACK_AVAILABLE = "https://archive.org/wayback/available"


def _get(sess, url: str, attempts: int = 3, **kw):
    """GET with a short retry on *transport* errors only (TLS EOF / reset seen from this box
    to archive.org). Same session, same identity; HTTP 4xx/5xx are returned, not retried here."""
    last = None
    for i in range(attempts):
        try:
            return request(sess, "GET", url, **kw)
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(5 * (i + 1))
    raise last


def _single_keys(p: ParsedQuery, op: str, negate: bool = False) -> list[tuple[str, str]]:
    return [(g[0].value, group_key(g)) for g in p.groups if len(g) == 1 and g[0].op == op and g[0].negate == negate]


def _sites_compatible(p: ParsedQuery, hosts: tuple[str, ...]) -> bool:
    """False when positive site: clauses exclude every host this source can return."""
    sites = [v for v, _ in _single_keys(p, "site")]
    if not sites:
        return True
    for s in sites:
        sh = s.split("/", 1)[0].lstrip(".")
        for h in hosts:
            if h == sh or h.endswith("." + sh):
                return True
    return False


def _date_bounds(p: ParsedQuery) -> tuple[Optional[str], Optional[str], list[str]]:
    before = _single_keys(p, "before")
    after = _single_keys(p, "after")
    keys = [k for _, k in before + after]
    return (before[0][0] if before else None, after[0][0] if after else None, keys)


def _yyyymmdd(v: Optional[str], end: bool = False) -> Optional[str]:
    if not v:
        return None
    parts = v.split("-")
    y = parts[0]
    m = parts[1].zfill(2) if len(parts) > 1 else ("12" if end else "01")
    d = parts[2].zfill(2) if len(parts) > 2 else ("31" if end else "01")
    return f"{y}{m}{d}"


# ---------------------------------------------------------------- Google CSE

def google_cse(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    """Official Programmable Search JSON API with operators mapped to native params."""
    endpoint = "https://www.googleapis.com/customsearch/v1"
    key, cx = _get_env("GOOGLE_CSE_KEY"), _get_env("GOOGLE_CSE_CX")
    if not key or not cx:
        return _empty_record("google_cse", "web_index", "skipped", "GOOGLE_CSE_KEY / GOOGLE_CSE_CX not set (official API only; Google HTML is never scraped)", endpoint=endpoint), []
    params = {"key": key, "cx": cx, "num": max(1, min(int(count), 10))}
    native: list[str] = []
    q_parts = []
    sites = _single_keys(p, "site")
    xsites = _single_keys(p, "site", True)
    if len(sites) == 1 and not xsites:
        params["siteSearch"], params["siteSearchFilter"] = sites[0][0], "i"
        native.append(sites[0][1])
    elif len(xsites) == 1 and not sites:
        params["siteSearch"], params["siteSearchFilter"] = xsites[0][0], "e"
        native.append(xsites[0][1])
    ft = _single_keys(p, "filetype")
    if len(ft) == 1:
        params["fileType"] = ft[0][0]
        native.append(ft[0][1])
    phrases = _single_keys(p, "phrase")
    if phrases:
        params["exactTerms"] = phrases[0][0]
        native.append(phrases[0][1])
    xterms = _single_keys(p, "term", True)
    if xterms:
        params["excludeTerms"] = " ".join(v for v, _ in xterms)
        native.extend(k for _, k in xterms)
    before, after, dkeys = _date_bounds(p)
    if before or after:
        # sort=date:r:START:END is the documented CSE date-range restrict.
        params["sort"] = f"date:r:{_yyyymmdd(after) or '19700101'}:{_yyyymmdd(before) or '29991231'}"
        native.extend(dkeys)
    # Everything not mapped stays in q as written (CSE q accepts Google syntax).
    mapped = set(native)
    for g in p.groups:
        k = group_key(g)
        if k in mapped:
            continue
        q_parts.append(" OR ".join(_render(c) for c in g))
    params["q"] = " ".join(q_parts) or p.core or "*"
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = request(sess, "GET", endpoint, params=params)
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("google_cse", "web_index", "error", f"request failed: {exc}", endpoint=endpoint), native
    sess.close()
    rec = _empty_record("google_cse", "web_index", "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=int((time.monotonic() - t0) * 1000), endpoint=endpoint, session=_session_meta(egress, ua, comp))
    rec["native_params"] = sorted(k for k in params if k not in {"key", "cx"})
    if resp.status_code in {401, 403, 429}:
        rec["status"] = "blocked"
        rec["reason"] = f"CSE HTTP {resp.status_code} (quota/auth); recorded, not retried under another identity"
        return rec, native
    if not resp.ok:
        return rec, native
    items = resp.json().get("items") or []
    rec["results"] = [
        _normalize_result(i, it.get("link") or "", it.get("title") or "", it.get("snippet") or "", extra={"mime": it.get("mime")} if it.get("mime") else None)
        for i, it in enumerate(items, start=1)
    ]
    return rec, native


def _render(c) -> str:
    sign = "-" if c.negate else ""
    if c.op == "term":
        return f"{sign}{c.value}"
    if c.op == "phrase":
        return f'{sign}"{c.value}"'
    if c.op == "around":
        return f"{c.extra.get('left')} AROUND({c.extra.get('n')}) {c.extra.get('right')}"
    v = f'"{c.value}"' if " " in c.value else c.value
    return f"{sign}{c.op}:{v}"


def render_query(p: ParsedQuery, allowed_ops: Optional[set] = None) -> tuple[str, list[str]]:
    """Re-render the query keeping only clauses whose op is in allowed_ops (plus plain terms/phrases)."""
    parts, native = [], []
    for g in p.groups:
        ok = all(c.op in {"term", "phrase"} or (allowed_ops is None or c.op in allowed_ops) for c in g)
        if ok:
            parts.append(" OR ".join(_render(c) for c in g))
            if not (len(g) == 1 and g[0].op == "term" and not g[0].negate):
                native.append(group_key(g))
        else:
            # Keep the positive text of dropped clauses as plain words so recall survives.
            for c in g:
                if not c.negate and c.op in {"intext", "intitle"}:
                    parts.append(f'"{c.value}"' if " " in c.value else c.value)
    return " ".join(parts), native


# ---------------------------------------------------------------- pass-through engines

def searxng(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    """Each SearXNG upstream gets the full operator query; it is 'asked', not trusted."""
    if not _get_env("SEARXNG_URL"):
        return [(_empty_record("searxng", "aggregator", "skipped", "SEARXNG_URL not set"), [])]
    q, native = render_query(p)
    out = []
    for up in searxng_upstreams_from_env():
        out.append((search_searxng_engine(q, count, egress, ua, profile, up), native))
    return out


def brave(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    if not os.environ.get("BRAVE_SEARCH_API_KEY") and os.environ.get("BRAVE_API_KEY"):
        os.environ["BRAVE_SEARCH_API_KEY"] = os.environ["BRAVE_API_KEY"]
    # Brave documents site:, filetype:, intitle:, inbody:, quotes and minus.
    q, native = render_query(p, {"site", "filetype", "intitle", "intext"})
    q = re.sub(r"\bintext:", "inbody:", q)
    return search_brave(q, count, egress, ua, profile), native


def marginalia(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    # Marginalia supports site: and quoted phrases and -term; other ops become words.
    q, native = render_query(p, {"site"})
    return search_marginalia(q, count, egress, ua, profile), native


def wikipedia(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    if not _sites_compatible(p, ("wikipedia.org", "en.wikipedia.org")):
        return _empty_record("wikipedia", "encyclopedia", "skipped", "site: excludes wikipedia.org; not queried"), []
    # CirrusSearch natively supports intitle: and quoted phrases.
    q, native = render_query(p, {"intitle"})
    native = [k for k in native if not k.startswith(("site:", "-site:"))]
    return search_wikipedia(q, count, egress, ua, profile), native


def openalex(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    if not _sites_compatible(p, ("openalex.org", "doi.org")):
        return _empty_record("openalex", "academic_index", "skipped", "site: excludes openalex/doi hosts; not queried"), []
    rec = search_openalex(p.core.replace('"', ""), max(count, 25), egress, ua, profile)
    before, after, dkeys = _date_bounds(p)
    for r in rec.get("results") or []:
        y = (r.get("extra") or {}).get("year")
        if y:
            r.setdefault("extra", {})["date"] = str(y)
    # Date filter applied by the verifier with publication_year as date (not natively here).
    return rec, []


# ---------------------------------------------------------------- archives (URL-pattern sources)

def _url_pattern(p: ParsedQuery) -> Optional[str]:
    sites = [v for v, _ in _single_keys(p, "site")]
    if len(sites) != 1:
        return None
    s = sites[0]
    host = s.split("/", 1)[0]
    if host.startswith(".") or "." not in host:
        return None  # TLD-only site: (e.g. .edu) is not a CDX prefix
    return s.rstrip("/") + "/*"


def _url_tokens(p: ParsedQuery) -> list[str]:
    toks = []
    for c in sum(p.groups, []):
        if not c.negate and c.op in {"term", "phrase", "intext", "intitle"}:
            toks.extend(t for t in re.split(r"[^0-9a-z]+", c.value.lower()) if len(t) >= 3)
    return list(dict.fromkeys(toks))


def _cdx_rank(rows: list[dict], p: ParsedQuery, count: int) -> list[dict]:
    toks = _url_tokens(p)
    scored = []
    for r in rows:
        pu = urlparse(r["url"].lower())
        path = pu.path
        # Only path hits count: a token sitting in a ?q= search URL is a search
        # page, not a document about the token.
        hits = sum(1 for t in toks if t in path)
        if pu.query:
            hits -= 0.5
        if toks and hits <= 0:
            continue
        scored.append((hits, r))
    scored.sort(key=lambda x: -x[0])
    return [r for _, r in scored[:count]]


_CC_LATEST: dict = {}


def commoncrawl(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    pattern = _url_pattern(p)
    if not pattern:
        return _empty_record("commoncrawl", "url_index", "skipped", "needs exactly one host-level site: (CDX is a URL-prefix index)"), []
    sess, comp = _open_session(ua, egress, profile)
    native = [k for _, k in _single_keys(p, "site")]
    try:
        if "api" not in _CC_LATEST:
            info = request(sess, "GET", f"{CC_INDEX}/collinfo.json", gap=2.0)
            if not info.ok:
                sess.close()
                return _empty_record("commoncrawl", "url_index", "blocked" if info.status_code in {403, 429, 503} else "error", f"collinfo HTTP {info.status_code}", http_status=info.status_code), native
            _CC_LATEST.update(info.json()[0])
        api = _CC_LATEST["cdx-api"]
        params = [("url", pattern), ("output", "json"), ("limit", "2000"), ("filter", "status:200")]
        for v, k in _single_keys(p, "inurl"):
            params.append(("filter", f"~url:.*{re.escape(v)}.*"))
            native.append(k)
        for v, k in _single_keys(p, "filetype"):
            params.append(("filter", f"~url:.*\\.{re.escape(v)}$"))
            native.append(k)
        t0 = time.monotonic()
        resp = request(sess, "GET", api, params=params, gap=3.0, timeout=90)
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("commoncrawl", "url_index", "error", f"request failed: {exc}", endpoint=CC_INDEX), native
    sess.close()
    rec = _empty_record("commoncrawl", "url_index", "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}: {(resp.text or '')[:160]}", http_status=resp.status_code, latency_ms=int((time.monotonic() - t0) * 1000), endpoint=api, session=_session_meta(egress, ua, comp))
    rec["collection"] = _CC_LATEST.get("id")
    if resp.status_code in {403, 429, 503}:
        rec["status"] = "blocked"
        return rec, native
    if resp.status_code == 404:
        rec["status"], rec["reason"] = "ok", "no captures match (CDX 404)"
        return rec, native
    if not resp.ok:
        return rec, native
    rows = []
    seen = set()
    for line in (resp.text or "").splitlines():
        try:
            o = json.loads(line)
        except ValueError:
            continue
        u = o.get("url")
        if not u or u in seen:
            continue
        seen.add(u)
        rows.append({"url": u, "date": (o.get("timestamp") or "")[:8], "mime": o.get("mime"), "warc": {k: o.get(k) for k in ("filename", "offset", "length")}})
    rec["cdx_rows"] = len(rows)
    picked = _cdx_rank(rows, p, count)
    rec["results"] = [
        _normalize_result(i, r["url"], "", "", extra={"mime": r["mime"], "crawl_date": r["date"], "warc": r["warc"], "date_semantics": "crawl date, not publication date"})
        for i, r in enumerate(picked, start=1)
    ]
    if not picked:
        rec["reason"] = f"{len(rows)} CDX rows; none contain a core-term token in the URL"
    return rec, native


def fetch_commoncrawl_text(warc: dict, ua: str, egress: dict) -> Optional[str]:
    """Fetch one WARC record by byte range from data.commoncrawl.org (no origin hit)."""
    try:
        off, ln = int(warc["offset"]), int(warc["length"])
    except (KeyError, TypeError, ValueError):
        return None
    sess, _ = _open_session(ua, egress, None)
    try:
        resp = request(sess, "GET", f"{CC_DATA}/{warc['filename']}", headers={"Range": f"bytes={off}-{off + ln - 1}"}, gap=2.0, timeout=60)
    except Exception:  # noqa: BLE001 — network failure = no archive text; caller falls back
        return None
    finally:
        sess.close()
    if resp.status_code not in {200, 206}:
        return None
    try:
        raw = gzip.GzipFile(fileobj=io.BytesIO(resp.content)).read()
    except OSError:
        return None
    # WARC headers \r\n\r\n HTTP headers \r\n\r\n body
    parts = raw.split(b"\r\n\r\n", 2)
    body = parts[2] if len(parts) == 3 else raw
    return _html_to_text(body.decode("utf-8", "replace"))


def wayback(p: ParsedQuery, count: int, egress: dict, ua: str, profile=None):
    pattern = _url_pattern(p)
    if not pattern:
        return _empty_record("wayback", "archive_index", "skipped", "needs exactly one host-level site: (CDX is a URL-prefix index)"), []
    native = [k for _, k in _single_keys(p, "site")]
    params = [("url", pattern), ("output", "json"), ("limit", "3000"), ("filter", "statuscode:200"), ("collapse", "urlkey"), ("fl", "original,timestamp,mimetype")]
    for v, k in _single_keys(p, "inurl"):
        params.append(("filter", f"original:.*{re.escape(v)}.*"))
        native.append(k)
    for v, k in _single_keys(p, "filetype"):
        params.append(("filter", f"original:.*\\.{re.escape(v)}$"))
        native.append(k)
    before, after, dkeys = _date_bounds(p)
    if before:
        params.append(("to", _yyyymmdd(before)))
    if after:
        params.append(("from", _yyyymmdd(after)))
    # before:/after: here bound the *snapshot* date, which is a proxy, so they are
    # not claimed as natively enforced; the verifier decides with the snapshot date.
    sess, comp = _open_session(ua, egress, profile)
    t0 = time.monotonic()
    try:
        resp = _get(sess, WAYBACK_CDX, params=params, gap=3.0, timeout=90)
    except Exception as exc:  # noqa: BLE001
        sess.close()
        return _empty_record("wayback", "archive_index", "error", f"request failed: {exc}", endpoint=WAYBACK_CDX), native
    sess.close()
    rec = _empty_record("wayback", "archive_index", "ok" if resp.ok else "error", "ok" if resp.ok else f"HTTP {resp.status_code}", http_status=resp.status_code, latency_ms=int((time.monotonic() - t0) * 1000), endpoint=WAYBACK_CDX, session=_session_meta(egress, ua, comp))
    if resp.status_code in {403, 429, 503}:
        rec["status"] = "blocked"
        return rec, native
    if not resp.ok:
        return rec, native
    try:
        data = resp.json()
    except ValueError:
        rec["status"], rec["reason"] = "error", "non-JSON CDX response"
        return rec, native
    rows = [{"url": r[0], "date": r[1][:8], "ts": r[1], "mime": r[2]} for r in data[1:]] if data else []
    rec["cdx_rows"] = len(rows)
    picked = _cdx_rank(rows, p, count)
    rec["results"] = [
        _normalize_result(i, r["url"], "", "", extra={"mime": r["mime"], "date": r["date"], "snapshot": f"https://web.archive.org/web/{r['ts']}/{r['url']}", "snapshot_ts": r["ts"], "date_semantics": "first-kept snapshot date (collapse=urlkey), not publication date"})
        for i, r in enumerate(picked, start=1)
    ]
    if not picked:
        rec["reason"] = f"{len(rows)} CDX rows; none contain a core-term token in the URL"
    return rec, native


def wayback_text(snapshot_ts: str, url: str, ua: str, egress: dict) -> Optional[str]:
    """Raw archived bytes via the id_ replay flag (archive.org, not the origin)."""
    sess, _ = _open_session(ua, egress, None)
    try:
        resp = _get(sess, f"https://web.archive.org/web/{snapshot_ts}id_/{url}", gap=3.0, timeout=60)
    except Exception:  # noqa: BLE001 — network failure = no archive text; caller falls back
        return None
    finally:
        sess.close()
    if not resp.ok:
        return None
    return _html_to_text(resp.text)


def earliest_snapshot(url: str, ua: str, egress: dict) -> Optional[str]:
    """YYYYMMDD of the earliest 200 Wayback capture of this exact URL, or None."""
    sess, _ = _open_session(ua, egress, None)
    try:
        resp = _get(sess, WAYBACK_CDX, params={"url": url, "output": "json", "limit": "1", "fl": "timestamp", "filter": "statuscode:200"}, gap=3.0, timeout=45)
    except Exception:  # noqa: BLE001
        return None
    finally:
        sess.close()
    if not resp.ok:
        return None
    try:
        rows = resp.json()
    except ValueError:
        return None
    return rows[1][0][:8] if len(rows) > 1 else None


def cache_lookup(target: str, timestamp: Optional[str], ua: str, egress: dict) -> dict:
    """cache: replacement — nearest Wayback snapshot plus a few neighbours from CDX."""
    sess, comp = _open_session(ua, egress, None)
    out = {"target": target, "requested_timestamp": timestamp, "source": "wayback"}
    try:
        params = {"url": target}
        if timestamp:
            params["timestamp"] = timestamp
        a = _get(sess, WAYBACK_AVAILABLE, params=params, gap=2.0)
        out["available_http"] = a.status_code
        if a.ok:
            snap = ((a.json().get("archived_snapshots") or {}).get("closest")) or None
            out["closest"] = snap  # nearest on either side of the timestamp (Wayback semantics)
        # With a before: bound, list the last 5 captures at or before it (what the page
        # looked like then); without one, the 5 most recent captures.
        c = _get(sess, WAYBACK_CDX, params={"url": target, "output": "json", "limit": "-5", "fl": "timestamp,statuscode,mimetype,digest", **({"to": timestamp} if timestamp else {})}, gap=3.0)
        out["cdx_http"] = c.status_code
        if c.ok and c.text.strip():
            rows = c.json()
            out["neighbours"] = [dict(zip(rows[0], r)) for r in rows[1:]] if rows else []
            for n in out["neighbours"]:
                n["replay"] = f"https://web.archive.org/web/{n['timestamp']}/{target}"
    except Exception as exc:  # noqa: BLE001
        out["error"] = str(exc)
    finally:
        sess.close()
    out["fetched_at"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    return out


# ---------------------------------------------------------------- polite live fetch

def _html_to_text(html: str) -> str:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(html[:3_000_000], "html.parser")
    for t in soup(["script", "style", "noscript"]):
        t.decompose()
    title = soup.title.get_text(" ", strip=True) if soup.title else ""
    text = soup.get_text(" ", strip=True)
    return (title + "\n" + text)[:600_000]


def fetch_live_text(url: str, ua: str, egress: dict) -> tuple[Optional[str], str]:
    """Fetch a page for local intext: checks. robots.txt respected; honest UA; 4s gap per host."""
    from robots import allowed

    ok, why = allowed(url, ua, egress)
    if not ok:
        return None, f"robots: {why}"
    sess, _ = _open_session(ua, egress, None)
    try:
        resp = request(sess, "GET", url, gap=4.0, timeout=30, retries_on_429=1)
    except Exception as exc:  # noqa: BLE001
        return None, f"fetch failed: {exc}"
    finally:
        sess.close()
    if resp.status_code in {403, 429, 503}:
        return None, f"blocked HTTP {resp.status_code} (recorded; not retried)"
    if not resp.ok:
        return None, f"HTTP {resp.status_code}"
    ctype = resp.headers.get("Content-Type", "")
    if "html" not in ctype and "text" not in ctype:
        return None, f"non-text content-type {ctype!r} (not parsed)"
    return _html_to_text(resp.text), "ok"


SOURCES = {
    "google_cse": google_cse,
    "searxng": searxng,
    "brave": brave,
    "marginalia": marginalia,
    "wikipedia": wikipedia,
    "openalex": openalex,
    "commoncrawl": commoncrawl,
    "wayback": wayback,
}
DEFAULT_SOURCES = ["google_cse", "searxng", "brave", "wikipedia", "openalex", "commoncrawl", "wayback"]
