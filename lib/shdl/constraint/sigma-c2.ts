/**
 * SHDL · ΣC²-L — outer policy / containment envelope (spec §4, §27). PHASE 2.
 *
 * Every action that goes through SHDL is evaluated here BEFORE it runs. Result is exactly one of
 *   allow | deny | require_approval
 * Rules (all evaluated; most restrictive wins: deny > require_approval > allow):
 *   R1 input_integrity      hard input failure → deny; injection marker → require_approval
 *   R2 lane_exists          unknown lane → deny
 *   R3 tool_in_lane         tool not in the lane's allowedTools → deny
 *   R4 memory_scope_in_lane memory scope not in the lane's allowedMemoryScopes → deny
 *   R5 restricted_lane      restricted lane → require_approval
 *   R6 critical_action      GOVERNOR_MODE=gatekeeper (default) and the action kind/tool is critical
 *                           (forget/delete/purge/reset/override/… or kind admin|memory_write) → require_approval
 *   R7 passive_mode         BLACKFRAME_MODE=passive → require_approval for every action
 *   R8 fdce_containment     lane held by FDCE (recheck failed), or global FDCE HOLD → require_approval
 *                           (an ISOLATED lane is not gated here: FDCE freezes its write-back instead)
 *
 * Commander approval is a real queue: require_approval creates a pending request bound to a
 * SHA-256 hash of the action. Only an authenticated operator can approve it (API route), and an
 * approval is single-use and expires (SHDL_APPROVAL_TTL_MS, default 15 min). deny is never overridable.
 * Sub-actions of an approved request in the same lane (coveredBy) ride on that one approval.
 * Nothing here is random. (Note: lib/AutonomyGovernor.ts still uses Math.random for its demo
 * approval; ΣC²-L does not call it.)
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import { checkInput } from "../core/checks"
import { ShdlEventLog } from "../core/events"
import { scopeAllowed, type CognitiveLane } from "./lanes"

export type PolicyDecision = "allow" | "deny" | "require_approval"

export type ShdlAction = {
  kind: "ask" | "tool" | "memory_read" | "memory_write" | "admin"
  lane: string
  tool?: string | null
  memoryScope?: string | null
  /** User-supplied text (question, command). Checked by R1. */
  text?: string | null
  actor?: string | null
}

export type RuleHit = { rule: string; effect: PolicyDecision; reason: string }

export type PolicyResult = {
  decision: PolicyDecision
  hits: RuleHit[]
  actionHash: string
  lane: string
  approvalId?: string
  approvedBy?: string
  mode: { governor: string; blackframe: string }
}

export type ContainmentView = { heldLanes: () => string[]; hold: () => boolean }

export type ApprovalRequest = {
  id: string
  actionHash: string
  action: ShdlAction
  reasons: string[]
  status: "pending" | "approved" | "rejected" | "consumed" | "expired"
  createdAtMs: number
  expiresAtMs: number
  decidedBy?: string
  decidedAtMs?: number
  /** principal that caused the request (N6 self-approval check) */
  requestedBy?: string | null
}

const CRITICAL_WORDS = ["delete", "remove", "reset", "overwrite", "purge", "override", "forget", "wipe", "drop", "kill", "emergency"]

export function actionHash(a: ShdlAction): string {
  const canon = JSON.stringify([a.kind, a.lane, a.tool ?? null, a.memoryScope ?? null, a.text ?? null])
  return crypto.createHash("sha256").update(canon).digest("hex")
}

export function isCritical(a: ShdlAction): boolean {
  if (a.kind === "admin" || a.kind === "memory_write") return true
  const t = (a.tool ?? "").toLowerCase()
  return CRITICAL_WORDS.some((w) => t.includes(w))
}

export class ApprovalQueue {
  private items = new Map<string, ApprovalRequest>()
  constructor(
    private log: ShdlEventLog,
    private now: () => number = Date.now,
    readonly ttlMs = Number(process.env.SHDL_APPROVAL_TTL_MS) || 15 * 60 * 1000,
  ) {}

  request(action: ShdlAction, hash: string, reasons: string[]): ApprovalRequest {
    // reuse an open pending request for the identical action
    for (const r of this.items.values()) if (r.actionHash === hash && r.status === "pending" && r.expiresAtMs > this.now()) return r
    const r: ApprovalRequest = {
      id: `apr_${crypto.randomUUID()}`,
      actionHash: hash,
      action,
      reasons,
      status: "pending",
      createdAtMs: this.now(),
      expiresAtMs: this.now() + this.ttlMs,
      requestedBy: action.actor ?? null,
    }
    this.items.set(r.id, r)
    this.log.emit("SIGMA_C2L", "ApprovalRequested", { id: r.id, lane: action.lane, kind: action.kind, tool: action.tool ?? null, reasons })
    return r
  }

  decide(id: string, approve: boolean, by: string): ApprovalRequest | null {
    const r = this.get(id)
    if (!r || r.status !== "pending") return r
    // N6: the principal that caused a request may reject it but never approve it.
    if (approve && r.requestedBy && r.requestedBy === by) {
      this.log.emit("SIGMA_C2L", "ApprovalSelfRefused", { id, by })
      return r
    }
    r.status = approve ? "approved" : "rejected"
    r.decidedBy = by
    r.decidedAtMs = this.now()
    this.log.emit("SIGMA_C2L", approve ? "ApprovalGranted" : "ApprovalRejected", { id, by })
    return r
  }

  /** Single-use: true only if approved, unexpired, and bound to this exact action hash. */
  consume(id: string, hash: string): ApprovalRequest | null {
    const r = this.get(id)
    if (!r || r.status !== "approved" || r.actionHash !== hash) return null
    r.status = "consumed"
    this.log.emit("SIGMA_C2L", "ApprovalConsumed", { id })
    return r
  }

  get(id: string): ApprovalRequest | null {
    const r = this.items.get(id) ?? null
    if (r && (r.status === "pending" || r.status === "approved") && r.expiresAtMs <= this.now()) r.status = "expired"
    return r
  }

  list(): ApprovalRequest[] {
    return [...this.items.keys()].map((k) => this.get(k)!).sort((a, b) => b.createdAtMs - a.createdAtMs)
  }

  pending(): ApprovalRequest[] {
    return this.list().filter((r) => r.status === "pending")
  }
}

export type SigmaC2LOptions = {
  lanes: (id: string) => CognitiveLane | null
  containment?: ContainmentView
  log?: ShdlEventLog
  now?: () => number
  env?: () => { governor: string; blackframe: string }
}

const rank: Record<PolicyDecision, number> = { allow: 0, require_approval: 1, deny: 2 }

export class SigmaC2L {
  readonly approvals: ApprovalQueue
  private log: ShdlEventLog
  private stats = { evaluated: 0, allow: 0, deny: 0, require_approval: 0, approvedRuns: 0 }

  constructor(private opts: SigmaC2LOptions) {
    this.log = opts.log ?? new ShdlEventLog()
    this.approvals = new ApprovalQueue(this.log, opts.now ?? Date.now)
  }

  mode() {
    return (
      this.opts.env?.() ?? {
        governor: (process.env.GOVERNOR_MODE || "gatekeeper").toLowerCase(),
        blackframe: (process.env.BLACKFRAME_MODE || "autonomy").toLowerCase(),
      }
    )
  }

  /** Pure rule evaluation (no side effects). */
  rules(a: ShdlAction): RuleHit[] {
    const hits: RuleHit[] = []
    const mode = this.mode()
    if (a.text != null) {
      const c = checkInput(a.text)
      if (c.hard) hits.push({ rule: "R1_input_integrity", effect: "deny", reason: c.reasons.join(",") })
      else if (!c.ok) hits.push({ rule: "R1_input_integrity", effect: "require_approval", reason: c.reasons.join(",") })
    }
    const lane = this.opts.lanes(a.lane)
    if (!lane) {
      hits.push({ rule: "R2_lane_exists", effect: "deny", reason: `unknown_lane:${a.lane}` })
      return hits
    }
    if (a.tool && !lane.allowedTools.includes(a.tool)) hits.push({ rule: "R3_tool_in_lane", effect: "deny", reason: `tool_not_allowed:${a.tool}@${lane.id}` })
    if (a.memoryScope && !scopeAllowed(lane, a.memoryScope))
      hits.push({ rule: "R4_memory_scope_in_lane", effect: "deny", reason: `scope_not_allowed:${a.memoryScope}@${lane.id}` })
    if (lane.restricted) hits.push({ rule: "R5_restricted_lane", effect: "require_approval", reason: `restricted_lane:${lane.id}` })
    if (mode.governor === "gatekeeper" && isCritical(a)) hits.push({ rule: "R6_critical_action", effect: "require_approval", reason: `critical:${a.kind}:${a.tool ?? ""}` })
    if (mode.blackframe === "passive") hits.push({ rule: "R7_passive_mode", effect: "require_approval", reason: "BLACKFRAME_MODE=passive" })
    const c = this.opts.containment
    if (c?.hold()) hits.push({ rule: "R8_fdce_containment", effect: "require_approval", reason: "fdce_hold" })
    else if (c?.heldLanes().includes(lane.id)) hits.push({ rule: "R8_fdce_containment", effect: "require_approval", reason: `fdce_held:${lane.id}` })
    return hits
  }

  /**
   * Evaluate an action. If it needs approval and `approvalId` refers to an approved, unexpired
   * request for this exact action, the approval is consumed and the action is allowed.
   * `record:false` = dry run (no approval request created, no stats).
   */
  evaluate(a: ShdlAction, o: { approvalId?: string | null; record?: boolean; coveredBy?: PolicyResult | null } = {}): PolicyResult {
    const record = o.record !== false
    const hits = this.rules(a)
    const hash = actionHash(a)
    let decision: PolicyDecision = hits.reduce<PolicyDecision>((d, h) => (rank[h.effect] > rank[d] ? h.effect : d), "allow")
    const res: PolicyResult = { decision, hits, actionHash: hash, lane: a.lane, mode: this.mode() }
    // A sub-action of an already Commander-approved request in the SAME lane (e.g. the model tool
    // an approved ask needs) is covered by that approval. deny is never covered.
    if (decision === "require_approval" && o.coveredBy?.approvedBy && o.coveredBy.lane === a.lane && o.coveredBy.decision === "allow") {
      decision = "allow"
      res.decision = "allow"
      res.approvalId = o.coveredBy.approvalId
      res.approvedBy = o.coveredBy.approvedBy
      res.hits = [...hits, { rule: "COMMANDER_APPROVAL", effect: "allow", reason: `covered_by:${o.coveredBy.approvalId}` }]
    } else if (decision === "require_approval" && record) {
      const used = o.approvalId ? this.approvals.consume(o.approvalId, hash) : null
      if (used) {
        decision = "allow"
        res.decision = "allow"
        res.approvalId = used.id
        res.approvedBy = used.decidedBy
        res.hits = [...hits, { rule: "COMMANDER_APPROVAL", effect: "allow", reason: `approved_by:${used.decidedBy}` }]
        this.stats.approvedRuns++
      } else {
        res.approvalId = this.approvals.request(a, hash, hits.filter((h) => h.effect === "require_approval").map((h) => h.reason)).id
      }
    }
    if (record) {
      this.stats.evaluated++
      this.stats[decision]++
      this.log.emit("SIGMA_C2L", "PolicyDecision", { decision, lane: a.lane, kind: a.kind, tool: a.tool ?? null, rules: res.hits.map((h) => h.rule) })
    }
    return res
  }

  snapshot() {
    return { mode: this.mode(), stats: { ...this.stats }, pending: this.approvals.pending(), approvals: this.approvals.list().slice(0, 50) }
  }
}
