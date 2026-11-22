"""Minimal robots.txt check for HTML adapters. Official API adapters do not use this."""

from __future__ import annotations

from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

from session import DEFAULT_UA, new_session, request

_CACHE: dict[str, RobotFileParser] = {}


def allowed(url: str, user_agent: str = DEFAULT_UA, egress: dict | None = None) -> tuple[bool, str]:
    parts = urlparse(url)
    origin = f"{parts.scheme}://{parts.netloc}"
    robots_url = origin + "/robots.txt"
    rp = _CACHE.get(origin)
    if rp is None:
        rp = RobotFileParser()
        rp.set_url(robots_url)
        sess = new_session(user_agent, egress)
        try:
            resp = request(sess, "GET", robots_url, gap=1.0)
            if resp.status_code == 200 and resp.text:
                rp.parse(resp.text.splitlines())
            else:
                # No robots file (404) → conventional allow. Network/other errors: fail closed for HTML.
                if resp.status_code in {404, 410}:
                    rp.parse(["User-agent: *", "Allow: /"])
                else:
                    return False, f"robots.txt HTTP {resp.status_code}; HTML adapter refused"
        except Exception as exc:  # noqa: BLE001
            return False, f"robots.txt fetch failed: {exc}; HTML adapter refused"
        finally:
            sess.close()
        _CACHE[origin] = rp
    ok = rp.can_fetch(user_agent, url)
    if not ok:
        # Also try the wildcard agent if the UA-specific rule was empty; RobotFileParser handles this.
        return False, f"robots.txt disallows {url} for this user-agent"
    return True, "allowed"
