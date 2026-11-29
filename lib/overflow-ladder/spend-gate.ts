/**
 * Spend gate — hub port of singular-ty-engines termux_engine `_spend_allowed`.
 *
 * Default mode is `free_only`. Under free_only a PAID rung (RunPod serverless API, a pod the
 * operator declared paid, any create/start mutation) is refused unless an allow file exists AND
 * contains `i-approve-spend` (or `allow_spend`). The allow file may also carry:
 *   budget_usd=5        (hard cap the operator approved; shown in UI, enforced by callers)
 *   expires=2026-12-01  (ISO date/datetime; after this the file no longer allows spend)
 * Inference against an already-running pod you reach over a private tunnel is the free path
 * (same rule as termux_engine: "infer against existing URL does not need the flag").
 *
 * Never reads or returns secrets. The allow file holds no keys.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"

export type SpendMode = "free_only" | "approved"
export type CostTier = "free" | "existing-pod" | "unverified" | "paid"

export interface SpendGateEnv {
  [k: string]: string | undefined
}

export interface SpendGateHooks {
  env?: SpendGateEnv
  readFile?: (p: string) => string | null
  now?: () => number
  cwd?: string
}

export interface SpendGateStatus {
  mode: SpendMode
  gateFile: string
  gateFilePresent: boolean
  approved: boolean
  budgetUsd: number | null
  expiresAt: string | null
  expired: boolean
  reason: string
}

function defaultRead(p: string): string | null {
  try {
    return fs.readFileSync(p, "utf8")
  } catch {
    return null
  }
}

export function spendGateFile(hooks?: SpendGateHooks): string {
  const env = hooks?.env ?? process.env
  const explicit = env.SPEND_GATE_FILE?.trim()
  if (explicit) return explicit
  return path.join(hooks?.cwd ?? process.cwd(), "local-data", "spend-gate.allow")
}

export function readSpendGate(hooks?: SpendGateHooks): SpendGateStatus {
  const env = hooks?.env ?? process.env
  const read = hooks?.readFile ?? defaultRead
  const now = hooks?.now ? hooks.now() : Date.now()
  const rawMode = (env.SPEND_GATE || "free_only").trim().toLowerCase()
  const gateFile = spendGateFile(hooks)
  const text = read(gateFile)
  const present = text != null
  const lower = (text || "").toLowerCase()
  const phrase = lower.includes("i-approve-spend") || lower.includes("allow_spend")
  const budgetMatch = lower.match(/budget_usd\s*=\s*([0-9]+(?:\.[0-9]+)?)/)
  const budgetUsd = budgetMatch ? Number(budgetMatch[1]) : null
  const expMatch = (text || "").match(/expires\s*=\s*([0-9T:\-+.Z]+)/i)
  const expiresAt = expMatch ? expMatch[1] : null
  const expMs = expiresAt ? Date.parse(expiresAt) : NaN
  const expired = expiresAt != null && (!Number.isFinite(expMs) || expMs < now)

  // SPEND_GATE is informational: whatever it says, the allow file is always required
  // (same as termux_engine). There is no env-only way to open paid rungs.
  void rawMode
  let approved = false
  let reason: string
  if (!present) {
    reason = `free_only: no allow file at ${gateFile} — paid rungs are blocked`
  } else if (!phrase) {
    reason = "free_only: allow file present but missing the phrase i-approve-spend — paid rungs are blocked"
  } else if (expired) {
    reason = `free_only: allow file expired (${expiresAt}) — paid rungs are blocked`
  } else if (budgetUsd != null && budgetUsd <= 0) {
    reason = "free_only: allow file budget_usd is 0 — paid rungs are blocked"
  } else {
    approved = true
    reason = budgetUsd != null ? `approved: allow file present, budget_usd=${budgetUsd}` : "approved: allow file present (no budget cap set)"
  }
  return { mode: approved ? "approved" : "free_only", gateFile, gateFilePresent: present, approved, budgetUsd, expiresAt, expired, reason }
}

const PAID_HOST = /(^|\.)runpod\.(ai|io|net)$/i

/** 100.64.0.0/10 (Tailscale CGNAT) */
function isTailnetV4(h: string): boolean {
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (!m) return false
  const a = Number(m[1])
  const b = Number(m[2])
  return a === 100 && b >= 64 && b <= 127
}

export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "")
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.startsWith("127.")) return true
  if (h === "host.docker.internal" || h === "gateway.docker.internal") return true
  if (h.endsWith(".ts.net") || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".internal")) return true
  if (/^10\./.test(h) || /^192\.168\./.test(h)) return true
  const m172 = h.match(/^172\.(\d+)\./)
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true
  if (isTailnetV4(h)) return true
  if (/^f[cd][0-9a-f]{2}:/.test(h)) return true
  return false
}

/**
 * Classify what a call to this URL costs.
 *  - private/loopback/tailnet host → existing-pod (or free when declared)
 *  - *.runpod.ai / .io / .net      → paid (serverless billing / proxy to a billed pod)
 *  - anything else                  → unverified (shown as such; never claimed free)
 * `declared` (free|community|paid) overrides when the operator knows better.
 */
export function classifyTier(url: string, declared?: string | null): CostTier {
  const d = (declared || "").trim().toLowerCase()
  if (d === "paid") return "paid"
  let host = ""
  try {
    host = new URL(url).hostname
  } catch {
    return "unverified"
  }
  if (PAID_HOST.test(host)) return d === "free" || d === "community" ? "free" : "paid"
  if (d === "free" || d === "community") return "free"
  if (isPrivateHost(host)) return "existing-pod"
  return "unverified"
}

export interface GateDecision {
  allowed: boolean
  tier: CostTier
  reason: string
}

export function gateCall(tier: CostTier, gate: SpendGateStatus): GateDecision {
  if (tier !== "paid") {
    return { allowed: true, tier, reason: tier === "unverified" ? "allowed: tier unverified (not a known billing host)" : `allowed: ${tier}` }
  }
  if (gate.approved) return { allowed: true, tier, reason: gate.reason }
  return { allowed: false, tier, reason: `spend_gate ${gate.reason}` }
}

/** Convenience for fabric/compute callers: is a call to `url` allowed right now? */
export function spendGateAllows(url: string, declared?: string | null, hooks?: SpendGateHooks): GateDecision {
  return gateCall(classifyTier(url, declared), readSpendGate(hooks))
}
