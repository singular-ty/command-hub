/**
 * AURORA BLACK — external drop client (server-side only).
 * The hub never hosts or builds the external bundle. It only calls the drop site's admin API
 * (singular-ty/black-aurora-drop on Vercel) with DROP_ADMIN_TOKEN from .env.local.
 * The drop site returns the code exactly once and stores only an HMAC of it.
 */

export type ExternalDropConfig = { ok: true; url: string; token: string } | { ok: false; error: string }

export function externalDropConfig(): ExternalDropConfig {
  const url = (process.env.DROP_URL || "").trim().replace(/\/$/, "")
  const token = (process.env.DROP_ADMIN_TOKEN || "").trim()
  if (!url) return { ok: false, error: "DROP_URL not set in .env.local" }
  if (!/^https:\/\//.test(url)) return { ok: false, error: "DROP_URL must be https" }
  if (token.length < 32) return { ok: false, error: "DROP_ADMIN_TOKEN not set in .env.local" }
  return { ok: true, url, token }
}

export async function dropAdmin(path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; body: unknown }> {
  const cfg = externalDropConfig()
  if (!cfg.ok) return { status: 503, body: { ok: false, error: cfg.error } }
  try {
    const res = await fetch(`${cfg.url}${path}`, {
      method: init?.method || "GET",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
    const body = await res.json().catch(() => ({ ok: false, error: `drop site returned ${res.status}` }))
    return { status: res.status, body }
  } catch (e) {
    return { status: 502, body: { ok: false, error: `drop site unreachable: ${String((e as Error).message || e).slice(0, 200)}` } }
  }
}
