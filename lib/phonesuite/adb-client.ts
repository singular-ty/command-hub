/**
 * Browser-side helpers for the Phone Suite /api/adb/* routes. Every privileged ADB route is
 * behind requireHubAuth, so the operator's hub token (held in memory only, never persisted)
 * is attached as a Bearer header.
 */

export function adbHeaders(token: string, json = false): Record<string, string> {
  const h: Record<string, string> = {}
  if (json) h["Content-Type"] = "application/json"
  if (token.trim()) h.Authorization = `Bearer ${token.trim()}`
  return h
}

/** Human-readable reason for a non-OK /api/adb/* response (honest; never invents success). */
export function describeAdbFailure(status: number, body: { error?: string; detail?: string; hint?: string } | null): string {
  const code = body?.error || ""
  if (status === 401) return "Hub token rejected — enter the HUB_API_TOKEN for this hub."
  if (status === 403 && code === "forbidden_secure_mode")
    return "ADB control is locked: set HUB_API_TOKEN on the hub and enter it in the Hub token field."
  if (status === 403) return body?.detail || "Forbidden by hub policy."
  if (code === "adb_not_installed") return body?.detail || "adb is not installed on the hub host."
  if (code === "device_unavailable") return `No device: ${body?.detail || "attach a device with USB debugging authorized."}`
  if (code === "invalid_input") return `Rejected: ${body?.detail || "invalid input"}`
  return body?.detail || body?.error || `Request failed (HTTP ${status})`
}

export async function readJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>
  } catch {
    return null
  }
}

/* ── Shared in-memory hub token (one input on /phone-suite feeds both suites) ── */

let hubToken = ""
const listeners = new Set<() => void>()

export function getHubToken(): string {
  return hubToken
}

export function setHubToken(next: string): void {
  hubToken = next
  for (const l of listeners) l()
}

export function subscribeHubToken(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** fetch() wrapper that attaches the current hub token as a Bearer header. */
export function fetchWithHubToken(url: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  if (hubToken.trim() && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${hubToken.trim()}`)
  return fetch(url, { ...init, headers })
}
