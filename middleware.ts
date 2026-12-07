import { NextResponse, type NextRequest } from "next/server"
import { cspConnectSources } from "@/lib/security/csp"
import { checkCsrf, parseAllowedOrigins } from "@/lib/security/csrf"
import { bootGateEnabled, isBootExempt, readCookie, verifySessionToken, SESSION_COOKIE } from "@/lib/aurora/session"

/**
 * Edge middleware: security headers + lightweight attack-signature gate.
 * Detection events are POSTed to /api/security/ids/ingest (Node) so Heimdall IDS can persist them.
 * Full request-body inspection happens in Node route guards (Edge cannot read all bodies safely).
 */

const PATH_TRAVERSAL =
  /(\.\.\/|\.\.\\|%2e%2e%2f|%2e%2e%5c|%252e%252e%252f|\.\.%2f|\.\.%5c)/i
const XSS_PROBE = /(<\s*script[\s>]|javascript\s*:|onerror\s*=|onload\s*=)/i
const SQLI_PROBE = /(\bunion\b\s+\bselect\b|\bdrop\b\s+\btable\b)/i

function isMediaBridgePath(pathname: string): boolean {
  return (
    pathname === "/companion" ||
    pathname.startsWith("/companion/") ||
    pathname === "/device-bridge-mobile" ||
    pathname.startsWith("/device-bridge-mobile/") ||
    pathname === "/ai/companion" ||
    pathname.startsWith("/ai/companion/") ||
    pathname === "/intel/cctv" ||
    pathname.startsWith("/intel/cctv/") ||
    pathname === "/intelligence/cctv" ||
    pathname.startsWith("/intelligence/cctv/")
  )
}

function securityHeaders(res: NextResponse, pathname = ""): NextResponse {
  res.headers.set("X-Content-Type-Options", "nosniff")
  res.headers.set("X-Frame-Options", "DENY")
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  // Default-deny sensors globally. The Device Bridge + CCTV wall need self-origin access.
  res.headers.set(
    "Permissions-Policy",
    isMediaBridgePath(pathname)
      ? "camera=(self), microphone=(self), geolocation=(self)"
      : "camera=(), microphone=(), geolocation=()",
  )
  res.headers.set("X-DNS-Prefetch-Control", "off")
  res.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'", // Next/dev needs eval; tighten in prod later
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "media-src 'self' blob:",
      "worker-src 'self'",
      // F13: no blanket https:/wss: — same origin, loopback, the map basemap host, plus an
      // explicit, validated HUB_CSP_CONNECT_EXTRA list (space/comma separated origins).
      `connect-src ${cspConnectSources().join(" ")}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
  )
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  }
  return res
}

function fireIngest(req: NextRequest, payload: Record<string, unknown>) {
  try {
    const url = new URL("/api/security/ids/ingest", req.nextUrl.origin)
    // fire-and-forget; Edge fetch to same origin
    void fetch(url, {
      method: "POST",
      // N1: the ingest route requires the hub token; without one configured the detection is
      // dropped here (the 403 response to the attacker still stands).
      headers: {
        "content-type": "application/json",
        ...(process.env.HUB_API_TOKEN ? { authorization: `Bearer ${process.env.HUB_API_TOKEN}` } : {}),
      },
      body: JSON.stringify(payload),
    }).catch(() => {})
  } catch {
    /* ignore */
  }
}

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl
  let hay = pathname + search
  try {
    hay = decodeURIComponent(hay)
  } catch {
    /* keep raw */
  }
  const reasons: string[] = []

  if (PATH_TRAVERSAL.test(hay)) reasons.push("path_traversal_signature")
  if (XSS_PROBE.test(hay)) reasons.push("xss_probe_signature")
  if (SQLI_PROBE.test(hay)) reasons.push("sqli_probe_signature")

  // Cross-site / content-type gate for mutating API calls (compromise audit 2026-11-27).
  const csrf = checkCsrf({
    method: req.method,
    pathname,
    selfOrigin: req.nextUrl.origin,
    headers: req.headers,
    allowedOrigins: parseAllowedOrigins(process.env.HUB_ALLOWED_ORIGINS),
  })
  if (!csrf.ok) {
    return securityHeaders(NextResponse.json({ ok: false, error: "cross_site_request_refused", reason: csrf.reason }, { status: 403 }), pathname)
  }

  if (reasons.length > 0 && pathname.startsWith("/api/")) {
    fireIngest(req, {
      severity: reasons.includes("path_traversal_signature") ? "high" : "medium",
      source: "heimdall-edge-middleware",
      message: `Detected [${reasons.join(", ")}] on ${req.method} ${pathname}`,
      blocked: true,
    })
    const res = NextResponse.json(
      { ok: false, error: "blocked_by_heimdall", reasons },
      { status: 403 },
    )
    return securityHeaders(res, pathname)
  }

  // AURORA BLACK boot gate: hub pages need a signed operator session (APIs keep their own guards).
  if (bootGateEnabled() && !isBootExempt(pathname)) {
    const session = verifySessionToken(readCookie(req.headers.get("cookie"), SESSION_COOKIE))
    if (!session) {
      const url = req.nextUrl.clone()
      url.pathname = "/boot"
      url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`
      return securityHeaders(NextResponse.redirect(url, 307), pathname)
    }
  }

  return securityHeaders(NextResponse.next(), pathname)
}

export const config = {
  runtime: "nodejs",
  matcher: ["/((?!_next/static|_next/image|favicon.ico|data-packs/).*)"],
}
