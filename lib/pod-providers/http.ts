/**
 * Tiny JSON HTTP helper for pod providers. Timeouts, no secret logging.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ProviderHooks, ProviderResult } from "./types"

export function envOf(hooks?: ProviderHooks): Record<string, string | undefined> {
  return hooks?.env ?? process.env
}

export function keyFrom(hooks: ProviderHooks | undefined, name: string): string | null {
  const v = envOf(hooks)[name]?.trim()
  if (!v || v.toLowerCase().includes("placeholder") || v === "changeme") return null
  return v
}

export async function jsonRequest<T>(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown },
  hooks?: ProviderHooks,
): Promise<ProviderResult<T>> {
  const f = hooks?.fetchImpl ?? fetch
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), hooks?.timeoutMs ?? 20_000)
  try {
    const res = await f(url, {
      method: init.method ?? "GET",
      headers: { Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
    })
    const text = await res.text()
    let data: unknown = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { raw: text.slice(0, 400) }
      }
    }
    if (!res.ok) {
      const msg = (data && typeof data === "object" && ("error" in data || "message" in data || "msg" in data))
        ? String((data as Record<string, unknown>).message ?? (data as Record<string, unknown>).msg ?? (data as Record<string, unknown>).error)
        : `HTTP ${res.status}`
      return { ok: false, status: "error", error: msg.slice(0, 300), httpStatus: res.status, data: data as T }
    }
    return { ok: true, status: "complete", data: data as T, httpStatus: res.status }
  } catch (e) {
    const err = e as Error
    return { ok: false, status: "error", error: err.name === "AbortError" ? "timeout" : err.message.slice(0, 300), httpStatus: null }
  } finally {
    clearTimeout(timer)
  }
}

export function notConfigured<T>(keyEnv: string): ProviderResult<T> {
  return { ok: false, status: "not_configured", error: `not_configured: set ${keyEnv} (server env, never in git)` }
}
