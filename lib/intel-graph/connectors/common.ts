/**
 * Connector-mesh shared helpers. Keys are read with literal process.env names (so .env.example coverage
 * can verify them) and are NEVER returned to clients, logged, or written into the graph.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransformCtx, TransformOutput } from "../transforms"

export function connectorEnv(name: string): string | null {
  const v = ((): string | undefined => {
    switch (name) {
      case "SHODAN_API_KEY":
        return process.env.SHODAN_API_KEY
      case "HIBP_API_KEY":
        return process.env.HIBP_API_KEY
      case "DEHASHED_API_KEY":
        return process.env.DEHASHED_API_KEY
      case "LEAKLOOKUP_API_KEY":
        return process.env.LEAKLOOKUP_API_KEY
      case "INTELX_API_KEY":
        return process.env.INTELX_API_KEY
      case "INTELX_API_URL":
        return process.env.INTELX_API_URL
      case "EXPLOITDB_PATH":
        return process.env.EXPLOITDB_PATH
      case "EXPLOITDB_WEB_FALLBACK":
        return process.env.EXPLOITDB_WEB_FALLBACK
      case "CERTSPOTTER_API_KEY":
        return process.env.CERTSPOTTER_API_KEY
      case "SECURITYTRAILS_API_KEY":
        return process.env.SECURITYTRAILS_API_KEY
      case "VIRUSTOTAL_API_KEY":
        return process.env.VIRUSTOTAL_API_KEY
      case "CIRCL_PDNS_USER":
        return process.env.CIRCL_PDNS_USER
      case "CIRCL_PDNS_PASSWORD":
        return process.env.CIRCL_PDNS_PASSWORD
      case "FOFA_API_KEY":
        return process.env.FOFA_API_KEY
      default:
        return undefined
    }
  })()
  return v && v.trim() ? v.trim() : null
}

export const UA = "singularity-command-hub/intel-graph (+https://github.com/singularity-defense)"

export type HttpResult = { ok: true; status: number; json: unknown; text: string } | { ok: false; status: number; error: string; text?: string }

/** fetch → parsed JSON with a timeout. Non-2xx returns {ok:false,status} so callers can map 401/402/429 honestly. */
export async function httpJson(ctx: TransformCtx, url: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<HttpResult> {
  const f = ctx.fetchImpl ?? fetch
  let res: Response
  try {
    res = await f(url, { ...init, headers: { "user-agent": UA, accept: "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(ctx.timeoutMs ?? timeoutMs) })
  } catch (e) {
    return { ok: false, status: 0, error: `unreachable: ${(e as Error).message}`.slice(0, 300) }
  }
  const text = await res.text().catch(() => "")
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}`, text: text.slice(0, 300) }
  return { ok: true, status: res.status, json, text }
}

/** Map an upstream HTTP failure to an honest, typed error. */
export function upstreamFailure(provider: string, r: Extract<HttpResult, { ok: false }>): TransformOutput {
  if (r.status === 401 || r.status === 403) return { ok: false, error: "key_rejected", detail: `${provider} rejected the configured key (HTTP ${r.status}).` }
  if (r.status === 402) return { ok: false, error: "no_credits", detail: `${provider}: account has no remaining credits / plan does not include this endpoint (HTTP 402).` }
  if (r.status === 429) return { ok: false, error: "rate_limited", detail: `${provider} rate limit hit (HTTP 429) — retry later.` }
  if (r.status === 0) return { ok: false, error: "upstream_unreachable", detail: `${provider}: ${r.error}` }
  return { ok: false, error: "upstream_error", detail: `${provider}: ${r.error} ${r.text || ""}`.trim().slice(0, 300) }
}

const HOST_RE = /^(?=.{1,253}$)([a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
export function isHost(v: string): boolean {
  return HOST_RE.test(v)
}
export function isIp(v: string): boolean {
  return /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(v) || /^[0-9a-f]*:[0-9a-f:]+$/i.test(v)
}
/** Private / loopback / link-local / CGNAT / benchmarking — never sent to third-party lookups. */
export function isNonPublicIp(ip: string): boolean {
  if (ip.includes(":")) return /^(::1?$|fe[89ab]|f[cd]|::ffff:(10|127|192\.168)\.)/i.test(ip)
  const [a, b] = ip.split(".").map(Number)
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224
}

export const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v])
export const str = (v: unknown): string => (v === undefined || v === null ? "" : String(v)).trim()

/** Field names that carry credentials/secrets in breach records. Never copied into the graph. */
export const SECRET_FIELD_RE = /pass|hash|salt|secret|token|key|pin|cvv|ssn|security_?answer|license_?plate|dob|birth/i
