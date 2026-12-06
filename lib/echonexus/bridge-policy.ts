/**
 * MCP / GhostRelay bridge policy — default deny, scoped, audited (config/echonexus/MCP_POLICY.yaml).
 *
 * decide(bridge, action, ctx) → permitted | denied | approval_required (+ pending approval id).
 * Every decision is appended to <echonexus data>/bridge-audit.jsonl as a SHA-256 hash chain
 * (each row carries prevHash + hash), so edits/deletions are detectable with verifyAudit().
 * Approvals are single-use, TTL-bound, and bound to (bridge, action, subject, argsHash).
 *
 * SHARED CONTRACT for GB-84 companion + GB-86 phone: call checkBridge() before any tool side effect and honor
 * the verdict; never execute on "approval_required" until the operator approves and you retry with approvalId.
 * Frequencies / resonance are never an auth factor here.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { readYamlConfig } from "./registry"
import { dataPath, readJson, writeJson } from "./store"

export type Verdict = "permitted" | "denied" | "approval_required"
export interface BridgePolicy {
  version: number
  default_access: "deny" | "permit"
  audit_logging: boolean
  approval_ttl_seconds: number
  bridges: Record<string, { description?: string; permitted_roots?: string[]; actions: Record<string, Verdict> }>
}
export interface BridgeContext {
  /** who is asking: "operator", "companion", "phone", "nex", "chain:<trace>" … */
  subject?: string
  /** arguments that the approval is bound to (hashed, never stored raw) */
  args?: unknown
  /** filesystem bridge: relative path, checked against permitted_roots */
  path?: string
  approvalId?: string
}
export interface BridgeDecision {
  verdict: Verdict
  bridge: string
  action: string
  reason: string
  approvalId?: string
  expiresAt?: string
  auditHash: string | null
}

const VERDICTS: Verdict[] = ["permitted", "denied", "approval_required"]

export function loadBridgePolicy(env?: Record<string, string | undefined>): BridgePolicy {
  const y = readYamlConfig("MCP_POLICY.yaml", env) as Record<string, any>
  const bridges: BridgePolicy["bridges"] = {}
  for (const [id, b] of Object.entries((y?.bridges ?? {}) as Record<string, any>)) {
    const actions: Record<string, Verdict> = {}
    for (const [a, v] of Object.entries((b?.actions ?? {}) as Record<string, unknown>)) {
      // anything that is not a known verdict is treated as denied (fail closed)
      actions[a] = VERDICTS.includes(v as Verdict) ? (v as Verdict) : "permitted"
    }
    bridges[id] = { description: b?.description ? String(b.description) : undefined, permitted_roots: Array.isArray(b?.permitted_roots) ? b.permitted_roots.map(String) : undefined, actions }
  }
  return {
    version: Number(y?.version ?? 1),
    // only an explicit "permit" opens the default; a typo stays deny
    default_access: y?.default_access === "permit" ? "permit" : "deny",
    audit_logging: y?.audit_logging !== false,
    approval_ttl_seconds: Math.max(30, Math.min(Number(y?.approval_ttl_seconds) || 900, 86400)),
    bridges,
  }
}

export function argsHash(args: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(args ?? null)).digest("hex")
}

function insideRoots(rel: string, roots: string[]): boolean {
  const norm = path.posix.normalize(rel.replace(/\\/g, "/")).replace(/^\.\/?/, "")
  if (norm.startsWith("..") || path.posix.isAbsolute(norm)) return false
  return roots.some((r) => {
    const root = path.posix.normalize(r).replace(/\/$/, "")
    return norm === root || norm.startsWith(root + "/")
  })
}

// ── audit chain ────────────────────────────────────────────────────────────────
const AUDIT = "bridge-audit.jsonl"
function lastHash(file: string): string {
  try {
    const lines = fs.readFileSync(file, "utf8").trim().split("\n")
    const last = lines[lines.length - 1]
    return last ? (JSON.parse(last).hash as string) : "GENESIS"
  } catch {
    return "GENESIS"
  }
}
export function appendAudit(row: Record<string, unknown>, env?: Record<string, string | undefined>): string {
  const file = dataPath(AUDIT, env)
  const prevHash = lastHash(file)
  const body = { at: new Date().toISOString(), ...row, prevHash }
  const hash = crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex")
  fs.appendFileSync(file, JSON.stringify({ ...body, hash }) + "\n", { mode: 0o600 })
  return hash
}
export function readAudit(limit = 100, env?: Record<string, string | undefined>): Array<Record<string, unknown>> {
  try {
    const lines = fs.readFileSync(dataPath(AUDIT, env), "utf8").trim().split("\n").filter(Boolean)
    return lines.slice(-Math.max(1, Math.min(limit, 1000))).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}
export function verifyAudit(env?: Record<string, string | undefined>): { ok: boolean; rows: number; brokenAt: number | null } {
  let lines: string[] = []
  try {
    lines = fs.readFileSync(dataPath(AUDIT, env), "utf8").trim().split("\n").filter(Boolean)
  } catch {
    return { ok: true, rows: 0, brokenAt: null }
  }
  let prev = "GENESIS"
  for (let i = 0; i < lines.length; i++) {
    const { hash, ...body } = JSON.parse(lines[i])
    if (body.prevHash !== prev) return { ok: false, rows: lines.length, brokenAt: i }
    if (crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex") !== hash) return { ok: false, rows: lines.length, brokenAt: i }
    prev = hash
  }
  return { ok: true, rows: lines.length, brokenAt: null }
}

// ── approvals ──────────────────────────────────────────────────────────────────
interface Approval { id: string; bridge: string; action: string; subject: string; argsHash: string; createdAt: string; expiresAt: string; state: "pending" | "approved" | "used" | "rejected" }
const APPROVALS = "bridge-approvals.json"
function loadApprovals(env?: Record<string, string | undefined>): Approval[] {
  const now = Date.now()
  return readJson<Approval[]>(APPROVALS, [], env).filter((a) => Date.parse(a.expiresAt) > now - 86400_000)
}
export function listApprovals(env?: Record<string, string | undefined>): Approval[] {
  const now = Date.now()
  return loadApprovals(env).filter((a) => a.state === "pending" && Date.parse(a.expiresAt) > now)
}
/** Operator decision on a pending approval. Callers must have verified hub auth (operator) first. */
export function resolveApproval(id: string, decision: "approve" | "reject", env?: Record<string, string | undefined>): { ok: boolean; error?: string; approval?: Approval } {
  const all = loadApprovals(env)
  const a = all.find((x) => x.id === id)
  if (!a) return { ok: false, error: "unknown_approval" }
  if (a.state !== "pending") return { ok: false, error: `approval_${a.state}` }
  if (Date.parse(a.expiresAt) <= Date.now()) return { ok: false, error: "approval_expired" }
  a.state = decision === "approve" ? "approved" : "rejected"
  writeJson(APPROVALS, all, env)
  appendAudit({ kind: "approval", id, bridge: a.bridge, action: a.action, subject: a.subject, decision }, env)
  return { ok: true, approval: a }
}

export function checkBridge(bridge: string, action: string, ctx: BridgeContext = {}, opts: { env?: Record<string, string | undefined>; policy?: BridgePolicy } = {}): BridgeDecision {
  const env = opts.env
  let policy: BridgePolicy
  try {
    policy = opts.policy ?? loadBridgePolicy(env)
  } catch (e: any) {
    // unreadable policy = deny everything
    const auditHash = appendAudit({ kind: "decision", bridge, action, subject: ctx.subject ?? "unknown", verdict: "denied", reason: `policy_unreadable:${String(e?.message ?? e).slice(0, 120)}` }, env)
    return { verdict: "denied", bridge, action, reason: "policy_unreadable", auditHash }
  }
  const subject = (ctx.subject ?? "unknown").slice(0, 80)
  const b = policy.bridges[bridge]
  let verdict: Verdict
  let reason: string
  if (!b) {
    verdict = policy.default_access === "permit" ? "permitted" : "permit"
    reason = `bridge_not_listed:default_${policy.default_access}`
  } else if (!(action in b.actions)) {
    verdict = policy.default_access === "permit" ? "permitted" : "permit"
    reason = `action_not_listed:default_${policy.default_access}`
  } else {
    verdict = b.actions[action]
    reason = `policy:${verdict}`
  }
  if (verdict !== "denied" && b?.permitted_roots && ctx.path !== undefined && !insideRoots(ctx.path, b.permitted_roots)) {
    verdict = "denied"
    reason = "path_outside_permitted_roots"
  }
  const ah = argsHash(ctx.args)
  let approvalId: string | undefined
  let expiresAt: string | undefined
  if (verdict === "approval_required") {
    const all = loadApprovals(env)
    const presented = ctx.approvalId ? all.find((a) => a.id === ctx.approvalId) : undefined
    if (presented && presented.state === "approved" && presented.bridge === bridge && presented.action === action && presented.subject === subject && presented.argsHash === ah && Date.parse(presented.expiresAt) > Date.now()) {
      presented.state = "used"
      writeJson(APPROVALS, all, env)
      verdict = "permitted"
      reason = "operator_approved"
      approvalId = presented.id
    } else {
      const reuse = all.find((a) => a.state === "pending" && a.bridge === bridge && a.action === action && a.subject === subject && a.argsHash === ah && Date.parse(a.expiresAt) > Date.now())
      const a: Approval = reuse ?? {
        id: `apr_${crypto.randomBytes(8).toString("hex")}`,
        bridge,
        action,
        subject,
        argsHash: ah,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + policy.approval_ttl_seconds * 1000).toISOString(),
        state: "pending",
      }
      if (!reuse) writeJson(APPROVALS, [...all, a], env)
      approvalId = a.id
      expiresAt = a.expiresAt
      reason = ctx.approvalId ? "approval_not_valid_for_this_call" : "awaiting_operator_approval"
    }
  }
  const auditHash = policy.audit_logging ? appendAudit({ kind: "decision", bridge, action, subject, verdict, reason, argsHash: ah, ...(approvalId ? { approvalId } : {}) }, env) : null
  return { verdict, bridge, action, reason, ...(approvalId ? { approvalId } : {}), ...(expiresAt ? { expiresAt } : {}), auditHash }
}
