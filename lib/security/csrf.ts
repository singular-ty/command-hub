/**
 * Cross-site request gate for mutating /api/* calls (compromise audit 2026-11-27).
 * The hub listens on 127.0.0.1, but any web page open in the operator's browser can still
 * send it a "simple" cross-site POST (text/plain JSON body, no preflight). This gate runs in
 * middleware (Edge-safe: no Node imports) and refuses, for POST/PUT/PATCH/DELETE on /api/*:
 *   - Sec-Fetch-Site other than same-origin / none (a page on another localhost port is
 *     "same-site", which is still refused)
 *   - an Origin header that is not this hub's origin or in HUB_ALLOWED_ORIGINS
 *   - a body whose Content-Type is not application/json (multipart/form-data only on upload
 *     routes; application/x-www-form-urlencoded only on Twilio webhooks)
 * Non-browser clients (agents, curl, the native console) send no Origin / Sec-Fetch-Site and
 * pass this gate; they still need the hub token.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const MULTIPART_ROUTES = [
  "/api/echopulse",
  "/api/kepler-engine",
  "/api/recon/person",
  "/api/db-search/json",
  "/api/adb/install",
  "/api/adb/push",
  "/api/offsec/reverse-engineering/targets",
  "/api/offsec/deception/capture",
]
export const FORM_ROUTES = ["/api/caller/status", "/api/caller/twiml"]
const DEFAULT_EXTRA_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"]

export type CsrfVerdict = { ok: true } | { ok: false; reason: string }

export interface CsrfInput {
  method: string
  pathname: string
  /** origin of the request URL as the hub sees it, e.g. http://127.0.0.1:3100 */
  selfOrigin: string
  headers: { get(name: string): string | null }
  allowedOrigins?: string[]
}

function mediaType(ct: string | null): string {
  return (ct || "").split(";")[0].trim().toLowerCase()
}

const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"]

/** Next's NextURL rewrites 127.0.0.1 to localhost; treat loopback names on the same port as one origin. */
export function loopbackAliases(origin: string): string[] {
  try {
    const u = new URL(origin)
    if (!LOOPBACK.includes(u.hostname) && u.hostname !== "::1") return [u.origin]
    const port = u.port ? `:${u.port}` : ""
    return LOOPBACK.map((h) => `${u.protocol}//${h}${port}`)
  } catch {
    return [origin]
  }
}

export function parseAllowedOrigins(env: string | undefined): string[] {
  return [...DEFAULT_EXTRA_ORIGINS, ...(env || "").split(",").map((s) => s.trim()).filter(Boolean)]
}

export function checkCsrf(input: CsrfInput): CsrfVerdict {
  const m = input.method.toUpperCase()
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(m)) return { ok: true }
  if (!input.pathname.startsWith("/api/")) return { ok: true }
  const h = input.headers
  const allowed = new Set([...loopbackAliases(input.selfOrigin), ...(input.allowedOrigins ?? [])])

  const sfs = h.get("sec-fetch-site")
  if (sfs && sfs !== "same-origin" && sfs !== "none") return { ok: false, reason: `sec_fetch_site_${sfs}` }

  const origin = h.get("origin")
  if (origin !== null) {
    if (origin === "null" || !allowed.has(origin)) return { ok: false, reason: "origin_not_allowed" }
  }

  const ct = mediaType(h.get("content-type"))
  const len = h.get("content-length")
  const hasBody = ct !== "" || (len !== null && len !== "0") || h.get("transfer-encoding") !== null
  if (!hasBody) return { ok: true }
  if (ct === "application/json" || ct.endsWith("+json")) return { ok: true }
  if (ct === "multipart/form-data" && MULTIPART_ROUTES.some((r) => input.pathname === r || input.pathname.startsWith(r + "/"))) return { ok: true }
  if (ct === "application/x-www-form-urlencoded" && FORM_ROUTES.includes(input.pathname)) return { ok: true }
  return { ok: false, reason: `content_type_not_allowed:${ct || "missing"}` }
}
