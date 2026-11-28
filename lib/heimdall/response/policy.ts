/**
 * Sensor-response lane policy (security batch 2026-11-27). Defaults are the values Christian
 * decided on 2026-11-27 (sensor architecture §6, Tier A/B). Overrides: HEIMDALL_RESPONSE_POLICY
 * (path to JSON) — every numeric override is clamped to its documented range; unknown keys ignored.
 * The canonical policy hash is stamped onto every action record.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"

const MIN = 60_000
const HOUR = 60 * MIN

export interface ResponsePolicy {
  tierA: { minConfidenceCritical: number; minConfidenceHigh: number; minSources: number; requireDeterministic: boolean }
  fpBudget: { suspendPer15m: number; quarantinePer15m: number; isolationPer60m: number; totalPer15m: number; totalPerDay: number }
  suspend: { maxMs: number; knownBadMaxMs: number }
  isolation: { timeoutMinutes: number; onTimeout: "auto-lift" | "hold"; witnessLostExpireMinutes: number }
  /** Witness host is deferred (Christian 2026-11-27): config only. null = no witness configured. */
  witness: { host: string | null; port: number }
  /** Management hosts that stay reachable during isolation (in addition to loopback, DHCP, witness). */
  managementHosts: string[]
  engagement: { defaultTtlMs: number; maxTtlMs: number }
}

export const DEFAULT_POLICY: ResponsePolicy = {
  tierA: { minConfidenceCritical: 85, minConfidenceHigh: 90, minSources: 2, requireDeterministic: true },
  fpBudget: { suspendPer15m: 3, quarantinePer15m: 5, isolationPer60m: 1, totalPer15m: 6, totalPerDay: 12 },
  suspend: { maxMs: 4 * HOUR, knownBadMaxMs: 24 * HOUR },
  isolation: { timeoutMinutes: 30, onTimeout: "auto-lift", witnessLostExpireMinutes: 15 },
  witness: { host: null, port: 443 },
  managementHosts: [],
  engagement: { defaultTtlMs: 8 * HOUR, maxTtlMs: 24 * HOUR },
}

const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const HOST_RE = /^(?:\d{1,3}(?:\.\d{1,3}){3}|[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)$/

export function loadPolicy(): ResponsePolicy {
  let o: Record<string, any> = {}
  const f = process.env.HEIMDALL_RESPONSE_POLICY?.trim()
  if (f) {
    try {
      o = JSON.parse(fs.readFileSync(f, "utf8"))
    } catch {
      o = {}
    }
  }
  const d = DEFAULT_POLICY
  const wh = (process.env.HEIMDALL_WITNESS_HOST?.trim() || o.witness?.host || null) as string | null
  const mgmt = [...(Array.isArray(o.managementHosts) ? o.managementHosts : []), ...(process.env.HEIMDALL_MGMT_HOSTS ?? "").split(",")]
    .map((s: unknown) => String(s ?? "").trim())
    .filter((s: string) => s && HOST_RE.test(s))
  return {
    tierA: {
      // thresholds can only be raised, never lowered below Christian's floor
      minConfidenceCritical: clamp(o.tierA?.minConfidenceCritical, 85, 100, d.tierA.minConfidenceCritical),
      minConfidenceHigh: clamp(o.tierA?.minConfidenceHigh, 90, 100, d.tierA.minConfidenceHigh),
      minSources: clamp(o.tierA?.minSources, 2, 8, d.tierA.minSources),
      requireDeterministic: true,
    },
    fpBudget: {
      // budgets can only be tightened
      suspendPer15m: clamp(o.fpBudget?.suspendPer15m, 0, 3, 3),
      quarantinePer15m: clamp(o.fpBudget?.quarantinePer15m, 0, 5, 5),
      isolationPer60m: clamp(o.fpBudget?.isolationPer60m, 0, 1, 1),
      totalPer15m: clamp(o.fpBudget?.totalPer15m, 0, 6, 6),
      totalPerDay: clamp(o.fpBudget?.totalPerDay, 0, 12, 12),
    },
    suspend: { maxMs: clamp(o.suspend?.maxMs, MIN, 4 * HOUR, d.suspend.maxMs), knownBadMaxMs: clamp(o.suspend?.knownBadMaxMs, MIN, 24 * HOUR, d.suspend.knownBadMaxMs) },
    isolation: {
      timeoutMinutes: clamp(Number(process.env.HEIMDALL_ISOLATION_TIMEOUT_MIN) || o.isolation?.timeoutMinutes, 5, 240, 30),
      onTimeout: (process.env.HEIMDALL_ISOLATION_ON_TIMEOUT || o.isolation?.onTimeout) === "hold" ? "hold" : "auto-lift",
      witnessLostExpireMinutes: clamp(Number(process.env.HEIMDALL_WITNESS_LOST_EXPIRE_MIN) || o.isolation?.witnessLostExpireMinutes, 5, 60, 15),
    },
    witness: { host: wh && HOST_RE.test(wh) ? wh : null, port: clamp(Number(process.env.HEIMDALL_WITNESS_PORT) || o.witness?.port, 1, 65535, 443) },
    managementHosts: mgmt,
    engagement: { defaultTtlMs: clamp(o.engagement?.defaultTtlMs, HOUR, 24 * HOUR, 8 * HOUR), maxTtlMs: 24 * HOUR },
  }
}

export function policyHash(p: ResponsePolicy): string {
  return crypto.createHash("sha256").update(JSON.stringify(p)).digest("hex")
}
