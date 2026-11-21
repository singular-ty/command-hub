/** Minimal JSON fetch for person-recon (injectable for tests). Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
export interface ReconCtx {
  fetchImpl?: typeof fetch
  timeoutMs?: number
}
export const RECON_UA = "singularity-command-hub/person-recon (lawful OSINT; +https://github.com/singularity-defense)"

export async function getJson(ctx: ReconCtx, url: string, init: RequestInit = {}): Promise<{ status: number; json: unknown; error?: string }> {
  const f = ctx.fetchImpl ?? fetch
  try {
    const res = await f(url, { redirect: "follow", ...init, headers: { "user-agent": RECON_UA, accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(ctx.timeoutMs ?? 12_000) })
    const text = await res.text().catch(() => "")
    let json: unknown = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    return { status: res.status, json }
  } catch (e) {
    return { status: 0, json: null, error: (e as Error).message.slice(0, 200) }
  }
}
export const s = (v: unknown): string => (v === undefined || v === null ? "" : String(v)).trim()
