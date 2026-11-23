"""Stateless HTTP sessions: no cookies, documented profiles, fail-closed egress, rate limits.

Hard limits: no captcha solving, no rate-limit evasion, no impersonation of real users.
A blocked or challenged session is recorded and we back off. Profiles are never
swapped to slip a challenge.
"""

from __future__ import annotations

import json
import os
import random
import time
import threading
import uuid
from http.cookiejar import Cookie, CookiePolicy
from typing import Optional
from urllib.parse import urlparse

import requests

DEFAULT_UA = (
    "TruthLens/0.1 (+https://github.com/singularity-defense/command-hub; "
    "privacy-research; clean-session)"
)
# A *static, documented* uniform UA in the Tor Browser / Firefox family.
# This is not a claim that we are Tor Browser (TLS/JS will not match).
TOR_BROWSER_UNIFORM_UA = "Mozilla/5.0 (Windows NT 10.0; rv:128.0) Gecko/20100101 Firefox/128.0"
TOR_BROWSER_UNIFORM_VIEWPORT = {"width": 1000, "height": 1000}

DEFAULT_TIMEOUT = 30
DEFAULT_GAP_SECONDS = 3.0
# Marginalia's documented shared "public" key is tightly rate-limited (QPM).
PUBLIC_KEY_GAP_SECONDS = 70.0

PROFILES = {
    "research": {
        "id": "research",
        "user_agent": DEFAULT_UA,
        "viewport": None,
        "notes": "Honest research client identifier. Default.",
    },
    "tor-browser-uniform": {
        "id": "tor-browser-uniform",
        "user_agent": TOR_BROWSER_UNIFORM_UA,
        "viewport": dict(TOR_BROWSER_UNIFORM_VIEWPORT),
        "notes": (
            "Documented uniform strings inspired by Tor Browser sameness. "
            "Not a Tor Browser. Viewport is recorded locally only. "
            "Never used as a retry-after-block disguise."
        ),
    },
}


class RejectAllCookies(CookiePolicy):
    """Refuse every cookie so the session cannot accumulate or send state."""

    netscape = True
    rfc2965 = False
    hide_cookie2 = True
    rfc2109_as_netscape = False

    def set_ok(self, cookie: Cookie, request) -> bool:  # noqa: ARG002
        return False

    def return_ok(self, cookie: Cookie, request) -> bool:  # noqa: ARG002
        return False

    def domain_return_ok(self, domain: str, request) -> bool:  # noqa: ARG002
        return False

    def path_return_ok(self, path: str, request) -> bool:  # noqa: ARG002
        return False


class EgressBlockedError(RuntimeError):
    """Non-direct egress was requested but no usable proxy is configured."""


def resolve_profile(name: Optional[str] = None) -> dict:
    raw = (name or os.environ.get("TRUTH_LENS_PROFILE") or "research").strip().lower() or "research"
    if raw not in PROFILES:
        raise ValueError(f"unknown profile {raw!r}; known: {sorted(PROFILES)}")
    prof = dict(PROFILES[raw])
    if prof.get("viewport"):
        prof["viewport"] = dict(prof["viewport"])
    return prof


def new_compartment(profile: Optional[dict] = None) -> dict:
    """Local-only compartment id. The UUID is never sent to an engine."""
    prof = dict(profile or resolve_profile())
    return {
        "compartment_id": str(uuid.uuid4()),
        "profile_id": prof["id"],
        "user_agent": prof["user_agent"],
        "viewport": prof.get("viewport"),
        "profile_notes": prof.get("notes"),
        "uuid_sent_to_engine": False,
    }


def _socks_library_available() -> bool:
    try:
        import socks  # noqa: F401  # PySocks, used by requests when socks:// is set
        return True
    except ImportError:
        return False


def _load_exits_map() -> dict[str, str]:
    path = (os.environ.get("TRUTH_LENS_EXITS_FILE") or "").strip()
    raw = (os.environ.get("TRUTH_LENS_EXITS_JSON") or "").strip()
    if path:
        data = json.loads(Path_read(path))
    elif raw:
        data = json.loads(raw)
    else:
        return {}
    if not isinstance(data, dict):
        raise EgressBlockedError("TRUTH_LENS_EXITS_* must be a JSON object of region -> proxy URL")
    out = {}
    for k, v in data.items():
        if isinstance(k, str) and isinstance(v, str) and v.strip():
            out[k.strip()] = v.strip()
    return out


def Path_read(path: str) -> str:
    from pathlib import Path
    return Path(path).read_text()


def _first_configured_proxy() -> str:
    for key in ("TRUTH_LENS_PROXY", "S3V3N_HTTP_PROXY", "S3V3N_TOR_SOCKS"):
        val = (os.environ.get(key) or "").strip()
        if val:
            return val
    return ""


def _scheme_ok(url: str) -> bool:
    return url.startswith(("http://", "https://", "socks5://", "socks5h://", "socks4://"))


def resolve_egress(mode: Optional[str] = None, region: Optional[str] = None) -> dict:
    mode = (
        (mode or os.environ.get("TRUTH_LENS_EGRESS") or os.environ.get("S3V3N_EGRESS_MODE") or "direct")
        .strip()
        .lower()
        or "direct"
    )
    if mode not in {"direct", "vpn", "tor", "proxy-chain", "socks"}:
        raise EgressBlockedError(f"unknown egress mode: {mode!r}")

    region = (region if region is not None else os.environ.get("TRUTH_LENS_EXIT_REGION") or "").strip()
    exit_class = (os.environ.get("TRUTH_LENS_EXIT_CLASS") or "").strip().lower() or (
        "tor" if mode == "tor" else "unknown"
    )
    if region and mode == "direct":
        raise EgressBlockedError(
            f"exit region {region!r} requested with mode=direct; a region requires a non-direct egress "
            "and a mapped operator proxy (fail-closed)"
        )
    try:
        exits = _load_exits_map()
    except EgressBlockedError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise EgressBlockedError(f"could not read operator exits map: {exc}") from exc
    proxy = ""
    if region:
        if region not in exits:
            raise EgressBlockedError(
                f"exit region {region!r} requested but not present in the operator exits map "
                "(TRUTH_LENS_EXITS_FILE / TRUTH_LENS_EXITS_JSON); fail-closed"
            )
        proxy = exits[region]
    else:
        proxy = _first_configured_proxy()
        if not proxy and exits.get("default"):
            proxy = exits["default"]

    proxies = None
    if proxy:
        if not _scheme_ok(proxy):
            raise EgressBlockedError(
                f"{mode} proxy URL must be http(s):// or socks5(h):// (got scheme {urlparse(proxy).scheme!r})"
            )
        if proxy.startswith("socks") and not _socks_library_available():
            raise EgressBlockedError(
                "SOCKS proxy configured but PySocks is not installed; fail-closed "
                "(no direct fallback). Install PySocks or expose an http:// gateway in front of the chain."
            )
        proxies = {"http": proxy, "https": proxy}

    if mode != "direct" and not proxies:
        raise EgressBlockedError(
            f"{mode} requested but no http(s)/socks proxy is configured; refusing direct fallback "
            "(fail-closed, same rule as docs/PRIVACY_EGRESS.md)."
        )

    # In direct mode a proxy is ignored unless the operator also set a mode that uses it.
    if mode == "direct":
        proxies = None

    route = "proxy" if proxies else "direct"
    # Never return the raw proxy URL to callers who might log it (may contain credentials).
    proxy_scheme = urlparse(proxy).scheme if proxy else None
    return {
        "mode": mode,
        "proxies": proxies,
        "route": route,
        "exit_region": region or None,
        "exit_class": exit_class if (proxies or mode != "direct") else "local-direct",
        "proxy_scheme": proxy_scheme if proxies else None,
        "proxy_configured": bool(proxies),
        "region_declared_by_operator": bool(region),
    }


class RateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._next: dict[str, float] = {}

    def wait(self, host: str, gap: float) -> None:
        # Small jitter so we do not pulse a host on a perfect metronome.
        # This is polite pacing, not a human-persona warmup (see DESIGN §8.4).
        jitter = random.uniform(0.0, min(0.75, max(0.0, gap) * 0.15)) if gap > 0 else 0.0
        with self._lock:
            now = time.monotonic()
            due = self._next.get(host, 0.0)
            delay = max(0.0, due - now)
            self._next[host] = max(now, due) + gap + jitter
        if delay:
            time.sleep(delay)

    def backoff(self, host: str, seconds: float) -> None:
        with self._lock:
            self._next[host] = max(self._next.get(host, 0.0), time.monotonic() + seconds)


_LIMITER = RateLimiter()

# Longest Retry-After we will sleep through inside one request (seconds). Longer = park the host.
MAX_RETRY_AFTER_SECONDS = float(os.environ.get("TRUTH_LENS_MAX_RETRY_AFTER", "120"))
_PARKED: dict[str, float] = {}  # host -> wall-clock time the server said to come back


def _emit(event: dict) -> None:
    """Append an HTTP event to the interruption watch log if TRUTH_LENS_INTERRUPT_LOG is set. Never raises."""
    path = os.environ.get("TRUTH_LENS_INTERRUPT_LOG")
    if not path:
        return
    try:
        rec = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "layer": "http", **event}
        with open(path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(rec) + "\n")
    except Exception:  # noqa: BLE001
        pass


def _synthetic_429(url: str, until: float) -> requests.Response:
    r = requests.Response()
    r.status_code = 429
    r.url = url
    r.reason = "parked locally (server Retry-After not yet elapsed)"
    r.headers["Retry-After"] = str(max(0, int(until - time.time())))
    r._content = b""  # noqa: SLF001
    return r


def new_session(
    user_agent: Optional[str] = None,
    egress: Optional[dict] = None,
    compartment: Optional[dict] = None,
) -> requests.Session:
    """Fresh session: no cookies in or out; compartment UUID is not placed on the wire."""
    if egress is None:
        egress = resolve_egress()
    if compartment is None:
        # Isolated default compartment so accidental reuse is still a new UUID.
        compartment = new_compartment(resolve_profile())
    sess = requests.Session()
    sess.cookies.set_policy(RejectAllCookies())
    sess.cookies.clear()
    sess.headers.clear()
    ua = user_agent or compartment.get("user_agent") or DEFAULT_UA
    sess.headers.update(
        {
            "User-Agent": ua,
            "Accept": "application/json, text/html;q=0.9, */*;q=0.1",
            "Accept-Language": "en-US,en;q=0.8",
            "DNT": "1",
        }
    )
    # Do not send a Referer, compartment id, or any client UUID.
    sess.trust_env = False  # ignore ambient HTTP_PROXY / env cookies; we set egress explicitly
    if egress.get("proxies"):
        sess.proxies.update(egress["proxies"])
    # Stash local metadata on the session object only (never serialized to headers).
    sess._truth_lens_compartment_id = compartment.get("compartment_id")  # noqa: SLF001
    return sess


def request(
    sess: requests.Session,
    method: str,
    url: str,
    *,
    gap: float = DEFAULT_GAP_SECONDS,
    timeout: int = DEFAULT_TIMEOUT,
    retries_on_429: int = 3,
    max_retry_after: Optional[float] = None,
    **kwargs,
) -> requests.Response:
    """HTTP request with rate limits. 429s honor Retry-After and back off; we do not change identity.

    Anti-trigger (interrupts/ANTI_TRIGGER.md): a Retry-After longer than ``max_retry_after`` (default
    MAX_RETRY_AFTER_SECONDS, env TRUTH_LENS_MAX_RETRY_AFTER) is NOT slept through. The host is parked
    until the server's own deadline and the 429 is returned at once, so the caller logs a BLOCK and
    moves to other sources. Measured cause: OpenAlex 429 with Retry-After ~11 h at 07:38 EST Nov 23
    stalled every worker in time.sleep here. Parked hosts get no new requests until the deadline
    (honoring the server), and identity never changes."""
    host = urlparse(url).hostname or "unknown"
    cap = MAX_RETRY_AFTER_SECONDS if max_retry_after is None else float(max_retry_after)
    parked = _PARKED.get(host)
    if parked and parked > time.time():
        _emit({"type": "http_parked_skip", "host": host, "http_status": 429, "parked_until": round(parked, 1)})
        return _synthetic_429(url, parked)
    last_exc: Optional[Exception] = None
    # Pop headers *once*. Doing it inside the 429 retry loop dropped API keys
    # on the second attempt (first call can be 429; retry then had no API-Key).
    headers = dict(kwargs.pop("headers", {}) or {})
    for banned in ("Cookie", "cookie", "X-Compartment-Id", "X-Client-Id", "X-Device-Id"):
        headers.pop(banned, None)
    for attempt in range(retries_on_429 + 1):
        _LIMITER.wait(host, gap)
        try:
            resp = sess.request(method, url, timeout=timeout, headers=headers, **kwargs)
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            raise
        # Drop any cookies that snuck past the policy.
        sess.cookies.clear()
        if resp.status_code in (403, 429, 503):
            _emit({"type": "http_status", "host": host, "http_status": resp.status_code,
                   "retry_after": resp.headers.get("Retry-After", ""), "attempt": attempt})
        if resp.status_code == 429 and attempt < retries_on_429:
            retry_after = resp.headers.get("Retry-After", "")
            try:
                wait = float(retry_after)
            except ValueError:
                wait = PUBLIC_KEY_GAP_SECONDS
            wait = max(wait, gap)
            if wait > cap:
                _PARKED[host] = time.time() + wait
                _LIMITER.backoff(host, wait)
                _emit({"type": "http_parked", "host": host, "http_status": 429, "retry_after_s": wait, "cap_s": cap})
                return resp
            _LIMITER.backoff(host, wait)
            time.sleep(wait)
            continue
        return resp
    if last_exc:
        raise last_exc
    raise RuntimeError("unreachable")
