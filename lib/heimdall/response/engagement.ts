/**
 * Engagement / red-team mode (sensor architecture §6.9.2, Q15). Commander-gated
 * (act=heimdall.engagement_enable|engagement_disable, tgt=engagement_id, ref=attestation hash),
 * signed scope attestation (heimdall.engagement.v1), auto-expires at min(window.end,
 * enabled_at + max_ttl) — default 8 h, hard cap 24 h. Tamper (bad sig, clock rollback) disables
 * immediately and raises engagement_tamper. While active: allowlisted tools and their children /
 * dropped files are alert-only; host-wide isolation is suppressed.
 */
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { canonical, readJson, sha256Hex, signPayload, verifyPayload, writeJson } from "./store"

export interface Attestation {
  schema: "heimdall.engagement.v1"
  engagement_id: string
  operator_id: string
  scope: { cidrs: string[]; hosts: string[] }
  not_scope: { cidrs: string[]; hosts: string[] }
  window: { start: string; end: string }
  max_ttl_ms?: number
  /** engagement-scoped tools (path + optional sha256) in addition to the persistent allowlist */
  tools?: { path: string; sha256?: string }[]
}
interface Stored {
  attestation: Attestation
  attestation_hash: string
  enabled_at: number
  expires_at: number
  sig: string
}

const FILE = "engagement.json"
const CIDR_RE = /^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/
const HOST_RE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/

export function parseAttestation(raw: unknown): { ok: true; a: Attestation } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "bad_attestation" }
  const o = raw as Record<string, any>
  for (const k of Object.keys(o)) if (!["schema", "engagement_id", "operator_id", "scope", "not_scope", "window", "max_ttl_ms", "tools"].includes(k)) return { ok: false, error: `unknown_field:${k}` }
  if (o.schema !== "heimdall.engagement.v1") return { ok: false, error: "bad_schema" }
  if (typeof o.engagement_id !== "string" || !/^[a-z0-9][a-z0-9_-]{2,63}$/.test(o.engagement_id)) return { ok: false, error: "bad_engagement_id" }
  if (typeof o.operator_id !== "string" || o.operator_id.length < 1 || o.operator_id.length > 64) return { ok: false, error: "bad_operator_id" }
  const lists = (s: any) => s && Array.isArray(s.cidrs) && Array.isArray(s.hosts) && s.cidrs.every((c: unknown) => typeof c === "string" && CIDR_RE.test(c)) && s.hosts.every((h: unknown) => typeof h === "string" && HOST_RE.test(h))
  if (!lists(o.scope) || !lists(o.not_scope)) return { ok: false, error: "bad_scope" }
  if (!o.window || Number.isNaN(Date.parse(o.window.start)) || Number.isNaN(Date.parse(o.window.end)) || Date.parse(o.window.end) <= Date.parse(o.window.start)) return { ok: false, error: "bad_window" }
  if (o.max_ttl_ms !== undefined && (typeof o.max_ttl_ms !== "number" || o.max_ttl_ms <= 0)) return { ok: false, error: "bad_max_ttl" }
  if (o.tools !== undefined && (!Array.isArray(o.tools) || o.tools.length > 64 || !o.tools.every((t: any) => t && typeof t.path === "string" && (t.path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(t.path)) && (t.sha256 === undefined || /^[0-9a-f]{64}$/i.test(t.sha256)))))
    return { ok: false, error: "bad_tools" }
  return { ok: true, a: o as Attestation }
}

export function attestationHash(a: Attestation): string {
  return sha256Hex(canonical(a))
}

const signedBody = (s: Omit<Stored, "sig">) => ({ attestation: s.attestation, attestation_hash: s.attestation_hash, enabled_at: s.enabled_at, expires_at: s.expires_at })

export function enableEngagement(raw: unknown, token: string | null | undefined, opts: { defaultTtlMs: number; maxTtlMs: number }, now = Date.now()) {
  const p = parseAttestation(raw)
  if (!p.ok) return { ok: false as const, status: 400, error: p.error }
  const a = p.a
  const start = Date.parse(a.window.start), end = Date.parse(a.window.end)
  if (now < start || now >= end) return { ok: false as const, status: 400, error: "outside_attestation_window" }
  const ttl = Math.min(a.max_ttl_ms ?? opts.defaultTtlMs, opts.maxTtlMs)
  if ((a.max_ttl_ms ?? 0) > opts.maxTtlMs) return { ok: false as const, status: 400, error: "max_ttl_exceeds_24h_cap" }
  const hash = attestationHash(a)
  const t = verifyCommanderToken(token, { action: "heimdall.engagement_enable", target: a.engagement_id, ref: hash }, now)
  if (!t.ok) return { ok: false as const, status: 403, error: `commander_token_${t.error}` }
  const s = { attestation: a, attestation_hash: hash, enabled_at: now, expires_at: Math.min(end, now + ttl) }
  writeJson(FILE, { ...s, sig: signPayload(signedBody(s)) })
  return { ok: true as const, engagement_id: a.engagement_id, expires_at: new Date(s.expires_at).toISOString(), attestation_hash: hash }
}

export function disableEngagement(token: string | null | undefined, now = Date.now()) {
  const cur = readJson<Stored>(FILE)
  if (!cur) return { ok: false as const, status: 404, error: "no_engagement" }
  const t = verifyCommanderToken(token, { action: "heimdall.engagement_disable", target: cur.attestation.engagement_id }, now)
  if (!t.ok) return { ok: false as const, status: 403, error: `commander_token_${t.error}` }
  writeJson(FILE, null)
  return { ok: true as const, engagement_id: cur.attestation.engagement_id }
}

export type EngagementState =
  | { active: true; attestation: Attestation; attestation_hash: string; expires_at: number }
  | { active: false; reason: string; tamper?: boolean; engagement_id?: string }

export function engagementState(now = Date.now()): EngagementState {
  const cur = readJson<Stored | null>(FILE)
  if (!cur) return { active: false, reason: "none" }
  const id = cur.attestation?.engagement_id
  const fail = (reason: string, tamper = false): EngagementState => {
    writeJson(FILE, null)
    return { active: false, reason, tamper, engagement_id: id }
  }
  if (!verifyPayload(signedBody(cur), cur.sig) || attestationHash(cur.attestation) !== cur.attestation_hash) return fail("engagement_tamper_bad_signature", true)
  if (now < cur.enabled_at) return fail("engagement_tamper_clock_rollback", true)
  if (now >= cur.expires_at || now >= Date.parse(cur.attestation.window.end)) return fail("engagement_expired")
  return { active: true, attestation: cur.attestation, attestation_hash: cur.attestation_hash, expires_at: cur.expires_at }
}

function ipInCidr(ip: string, cidr: string): boolean {
  const [base, bitsS] = cidr.split("/")
  const n = (x: string) => x.split(".").reduce((a, o) => (a << 8) + (Number(o) & 255), 0) >>> 0
  const bits = Number(bitsS)
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip) || bits < 0 || bits > 32) return false
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0
  return (n(ip) & mask) === (n(base) & mask)
}

/** §6.9.2: destination in scope, not in not_scope; witness endpoint is implicit not_scope. */
export function inScope(a: Attestation, dst: string, witnessHost: string | null): boolean {
  const host = dst.replace(/:\d+$/, "")
  if (witnessHost && host === witnessHost) return false
  if (a.not_scope.hosts.includes(host) || a.not_scope.cidrs.some((c) => ipInCidr(host, c))) return false
  return a.scope.hosts.includes(host) || a.scope.cidrs.some((c) => ipInCidr(host, c))
}
