/**
 * Browser-side helper for the route-auth sweep (2026-11-27). The hub UI's panels call
 * /api/* with plain fetch(); after the sweep those routes require the hub token. This adds
 * `Authorization: Bearer <token>` to SAME-ORIGIN /api/* requests only, when the operator has
 * stored a token (key "hub-api-token", the key the hub terminal panel already uses).
 * Cross-origin requests are never touched, and an explicit Authorization header wins.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const HUB_TOKEN_STORAGE_KEY = "hub-api-token"

export function shouldAttachHubToken(target: string, origin: string): boolean {
  try {
    const u = new URL(target, origin)
    return u.origin === origin && u.pathname.startsWith("/api/")
  } catch {
    return false
  }
}

export function withHubToken(input: RequestInfo | URL, init: RequestInit | undefined, token: string, origin: string): RequestInit | undefined {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
  if (!shouldAttachHubToken(url, origin)) return init
  const headers = new Headers(init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : undefined))
  let changed = false
  // The CSRF gate (lib/security/csrf.ts) only accepts JSON bodies; legacy panels post
  // JSON.stringify(...) without a content-type, which browsers send as text/plain.
  if (typeof init?.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json")
    changed = true
  }
  if (token && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${token}`)
    changed = true
  }
  return changed ? { ...init, headers } : init
}

let installed = false
export function installHubAuthFetch(): void {
  if (installed || typeof window === "undefined") return
  installed = true
  const original = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    let token = ""
    try {
      token = window.sessionStorage.getItem(HUB_TOKEN_STORAGE_KEY) || window.localStorage.getItem(HUB_TOKEN_STORAGE_KEY) || ""
    } catch {
      token = ""
    }
    return original(input, withHubToken(input, init, token.trim(), window.location.origin))
  }
}
