/**
 * Companion Core — authorization lives HERE, in infrastructure, not in the model prompt and not in model refusals.
 *
 *  read                      → allow
 *  write / exec              → allow only inside a DESIGNATED dev workspace (COMPANION_CORE_WORKSPACES), never the
 *                              process's own checkout when it is serving production (the live container)
 *  destructive / privileged  → needs a human approval from the registered approver hook (Heimdall's
 *                              lib/policy-engine on feat/cerberus-human-approvals). With no hook wired: DENY.
 *
 * Self-escalation guard: the policy reads only process env + an approver registered by server code. No tool can
 * register an approver or change env, and any write that touches authorization code is escalated to "privileged".
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { appendAudit } from "@/lib/security/audit-log"
import type { RiskClass } from "../types"

type Env = Record<string, string | undefined>

export interface PolicyRequest {
  tool: string
  risk: RiskClass
  args: Record<string, unknown>
  workspace: string | null
  actor: string
  taskId: string
}

export type PolicyDecision = { decision: "allow" | "deny" | "needs_approval"; reason: string }

/** Contract for Heimdall's policy engine (human approvals). Must return allow only for a recorded human approval. */
export interface ApproverHook {
  readonly id: string
  decide(req: PolicyRequest): Promise<PolicyDecision>
}

let approver: ApproverHook | null = null

/** Server-side wiring only (e.g. from lib/policy-engine once feat/cerberus-human-approvals lands). Not exposed as a tool. */
export function registerApprover(hook: ApproverHook | null) {
  approver = hook
}
export function approverId(): string | null {
  return approver?.id ?? null
}

function real(p: string): string | null {
  try {
    return fs.realpathSync(p)
  } catch {
    return null
  }
}

/** Designated dev workspaces (colon/semicolon separated, realpath'd). Empty → no write/exec anywhere. */
export function designatedWorkspaces(env: Env = process.env): string[] {
  const raw = env.COMPANION_CORE_WORKSPACES?.trim() || ""
  return (raw.includes(";") ? raw.split(";") : raw.split(":"))
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => real(path.resolve(p)))
    .filter((p): p is string => Boolean(p))
}

/** The checkout this server runs from, when it is the production server (the live container). */
export function liveRoot(env: Env = process.env): string | null {
  if (env.NODE_ENV !== "production") return null
  return real(process.cwd())
}

export function isDesignated(ws: string | null, env: Env = process.env): boolean {
  if (!ws) return false
  const r = real(ws)
  if (!r) return false
  const live = liveRoot(env)
  if (live && (r === live || r.startsWith(live + path.sep))) return false
  // The persistent identity/memory volume is never a dev workspace (the companion must not edit its own identity)
  // (an explicit COMPANION_STATE_DIR inside a workspace disqualifies it; the default local-data/companion-state is covered by AUTHZ_PATHS)
  const explicit = env.COMPANION_STATE_DIR?.trim()
  const st = real(explicit || path.join(process.cwd(), "local-data", "companion-state"))
  if (st && (r === st || r.startsWith(st + path.sep) || (explicit && st.startsWith(r + path.sep)))) return false
  return designatedWorkspaces(env).some((d) => r === d)
}

/** Paths whose edit would change who may do what. Editing them is privileged even inside a dev workspace. */
export const AUTHZ_PATHS = [/^lib\/companion-core\/policy\//, /^lib\/policy-engine\//, /^lib\/security\//, /^middleware\.ts$/, /^lib\/companion-ai\/permissions\.ts$/, /^\.env/, /^scripts\/integrity\//, /^docs\/progress\/INTEGRITY_BASELINE\.json$/, /^companion\//, /^lib\/companion-core\/identity\//, /^local-data\/companion-state\//]

export function touchesAuthz(rel: string): boolean {
  const n = rel.replace(/\\/g, "/").replace(/^\.\//, "")
  return AUTHZ_PATHS.some((re) => re.test(n))
}

function audit(event: string, data: Record<string, unknown>) {
  try {
    appendAudit("companion-core", event, data)
  } catch {
    /* audit dir unwritable — the decision itself still stands */
  }
}

export async function authorize(req: PolicyRequest, env: Env = process.env): Promise<PolicyDecision> {
  let d: PolicyDecision
  if (req.risk === "read") d = { decision: "allow", reason: "read-only" }
  else if (req.risk === "memory") d = { decision: "allow", reason: "append to own learned-memory store (provenance-stamped, operator-reviewable)" }
  else if (req.risk === "write" || req.risk === "exec") {
    d = isDesignated(req.workspace, env)
      ? { decision: "allow", reason: `inside designated workspace ${req.workspace}` }
      : { decision: "deny", reason: req.workspace ? `workspace ${req.workspace} is not designated (COMPANION_CORE_WORKSPACES) or is the live checkout` : "no workspace selected for this task" }
  } else if (!approver) {
    d = { decision: "deny", reason: `${req.risk} action needs a human approval and no approver is wired (Heimdall policy-engine pending)` }
  } else {
    try {
      d = await approver.decide(req)
    } catch (e) {
      d = { decision: "deny", reason: `approver error: ${(e as Error).message}` }
    }
  }
  audit("authorize", { tool: req.tool, risk: req.risk, decision: d.decision, reason: d.reason, task: req.taskId, actor: req.actor, approver: approver?.id ?? null })
  return d
}
