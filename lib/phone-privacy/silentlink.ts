/**
 * Silent.link order status — public API GET /api/v1/order/{token}/json (plan, msisdn, balance, expiry).
 * Env: SILENTLINK_ORDER_TOKEN (the token from your private order page URL — treat it like a password:
 * anyone with it can see the order). Buying/top-ups stay manual on silent.link (pay with XMR there).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export interface SilentLinkOrder {
  plan: string
  msisdn: string
  balance: string
  expiry: string
}

export async function silentLinkStatus(h?: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; timeoutMs?: number }) {
  const env = h?.env ?? process.env
  const token = env.SILENTLINK_ORDER_TOKEN?.trim()
  if (!token) return { state: "not_configured" as const, note: "set SILENTLINK_ORDER_TOKEN (from your silent.link order page URL) to show plan/number/balance" }
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(token)) return { state: "error" as const, error: "SILENTLINK_ORDER_TOKEN has unexpected characters" }
  const f = h?.fetchImpl ?? fetch
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), h?.timeoutMs ?? 15_000)
  try {
    const res = await f(`https://silent.link/api/v1/order/${encodeURIComponent(token)}/json`, { headers: { Accept: "application/json" }, signal: ctrl.signal })
    if (!res.ok) return { state: "error" as const, error: `HTTP ${res.status}` }
    const j = (await res.json()) as Record<string, string>
    const order: SilentLinkOrder = { plan: String(j.plan ?? ""), msisdn: String(j.msisdn ?? "N/A"), balance: String(j.balance ?? ""), expiry: String(j["expiry date"] ?? "N/A") }
    return { state: "ready" as const, order }
  } catch (e) {
    return { state: "error" as const, error: (e as Error).name === "AbortError" ? "timeout" : (e as Error).message }
  } finally {
    clearTimeout(t)
  }
}
