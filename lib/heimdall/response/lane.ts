/**
 * Heimdall sensor-response lane (security batch 2026-11-27; Christian t1030u + 2026-11-27
 * parameters; sensor architecture §6 Tier A/B, §6.9 Q15).
 *
 * Tier A (AUTOMATIC, no approval) — only for deterministic rule matches that pass the gate
 * (critical ≥85 / high ≥90 confidence AND ≥2 sources | known-bad | tamper):
 *   suspend_process (never kill; lease 4 h, 24 h for known-bad, auto-resume)
 *   quarantine_artifact (copy + deny-execute; original stays; no auto-restore)
 *   isolate_network (all but loopback/DHCP/witness/management; auto-lift 30 min unconfirmed
 *     or 15 min after the last witness contact; configurable; "hold" option)
 * Every action: reversible in one step, signed + hash-chained (audit stream
 * "sensor-response"), FP-budget capped (3 suspend / 5 quarantine per 15 min, 1 isolation per
 * 60 min, 6 per 15 min, 12 per day → deny, alert-only, flag).
 * Suppression order: operator allowlist → engagement relaxation → gate → veto → engagement
 * isolation suppression → FP budget. Allowlist/engagement suppressions never consume budget.
 * Tier B (kill, delete, wipe, config change) is never automatic: Commander token required, also
 * for allowlisted tools.
 * Actions run locally when the alert's host is this host; otherwise they become signed orders
 * that the sensor's contain executor pulls via GET /api/security/sensor/actions.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import os from "os"
import path from "path"
import { appendAudit } from "@/lib/security/audit-log"
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { recordIdsThreat } from "@/lib/security/ids-status"
import type { SensorEvent } from "@/lib/heimdall/sensor/schema"
import { setSensorResponseHook } from "@/lib/heimdall/sensor/ingest"
import { matchAllowlist, canonicalPath, type AllowlistAlert } from "./allowlist"
import { engagementState } from "./engagement"
import { defaultExecutor, type ContainExecutor } from "./executor"
import { loadPolicy, policyHash, type ResponsePolicy } from "./policy"
import { distinctSources, tierAGate } from "./scoring"
import { readJson, responseDir, signPayload, verifyPayload, writeJson } from "./store"
import { isProtectedImage, isProtectedPath, isProtectedPid } from "./veto"

export type TierAType = "suspend_process" | "quarantine_artifact" | "isolate_network"
export type TierBType = "kill_process" | "delete_file" | "wipe" | "config_change"
export type ActionStatus = "applied" | "ordered" | "delivered" | "reversed" | "expired" | "failed"

export interface ActionRecord {
  schema: "heimdall.action.v1"
  action_id: string
  tier: "A" | "B"
  type: TierAType | TierBType | "resume_process" | "restore_artifact" | "lift_isolation"
  status: ActionStatus
  host: string
  sensor_id: string
  local: boolean
  target: Record<string, unknown>
  applied_at: number
  expires_at: number | null
  held: boolean
  reverses?: string
  alert: { seq: number | null; rule_id?: string; severity?: string; confidence?: number; sources?: string[]; summary?: string }
  policy_hash: string
  quarantine?: { copy: string; sha256: string; original_mode: number }
  error?: string
  reversed_at?: number
  reversed_by?: string
}

interface LaneState {
  actions: ActionRecord[]
  flags: { ts: number; flag: string; detail: string }[]
  witness_last_ok: number | null
  budget_reset_at: number | null
}

const FILE = "lane-state.json"
const DAY = 24 * 3600_000

export interface LaneDeps {
  executor?: ContainExecutor
  now?: number
  localHost?: string
  policy?: ResponsePolicy
}

function localHostName(d: LaneDeps): string {
  return (d.localHost ?? process.env.HEIMDALL_LOCAL_HOST?.trim() ?? os.hostname()).toLowerCase()
}

function emptyState(): LaneState {
  return { actions: [], flags: [], witness_last_ok: null, budget_reset_at: null }
}

/** Signed state: a tampered ledger fails closed (Tier A denied until the owner resets with a Commander token). */
export function loadState(): { state: LaneState; tampered: boolean } {
  const raw = readJson<LaneState & { sig?: string }>(FILE)
  if (!raw) return { state: emptyState(), tampered: false }
  const { sig, ...body } = raw
  if (!verifyPayload(body, sig)) return { state: { ...emptyState(), ...body }, tampered: true }
  return { state: body as LaneState, tampered: false }
}

function saveState(s: LaneState): void {
  if (s.actions.length > 2000) s.actions = s.actions.filter((a) => a.status === "applied" || a.status === "ordered" || a.status === "delivered").concat(s.actions.slice(-1000))
  if (s.flags.length > 500) s.flags = s.flags.slice(-500)
  writeJson(FILE, { ...s, sig: signPayload(s) })
}

function audit(event: string, data: Record<string, unknown>, now: number) {
  return appendAudit("sensor-response", event, data, new Date(now))
}

function flag(s: LaneState, now: number, f: string, detail: string, severity: "medium" | "high" | "critical" = "high") {
  s.flags.push({ ts: now, flag: f, detail })
  recordIdsThreat({ severity, source: "heimdall-response", message: `${f}: ${detail}`.slice(0, 400) })
}

export function budgetUsage(s: LaneState, now: number) {
  const from = s.budget_reset_at ?? 0
  const live = s.actions.filter((a) => a.tier === "A" && a.status !== "failed" && !a.reverses && a.applied_at > from)
  const within = (ms: number, t?: string) => live.filter((a) => now - a.applied_at < ms && (!t || a.type === t)).length
  return {
    suspend15m: within(15 * 60_000, "suspend_process"),
    quarantine15m: within(15 * 60_000, "quarantine_artifact"),
    isolation60m: within(60 * 60_000, "isolate_network"),
    total15m: within(15 * 60_000),
    totalDay: within(DAY),
  }
}

function budgetDenied(s: LaneState, p: ResponsePolicy, type: TierAType, now: number): string | null {
  const u = budgetUsage(s, now)
  const b = p.fpBudget
  if (u.totalDay >= b.totalPerDay) return "fp_budget_exhausted:day"
  if (u.total15m >= b.totalPer15m) return "fp_budget_exhausted:total_15m"
  if (type === "suspend_process" && u.suspend15m >= b.suspendPer15m) return "fp_budget_exhausted:suspend_15m"
  if (type === "quarantine_artifact" && u.quarantine15m >= b.quarantinePer15m) return "fp_budget_exhausted:quarantine_15m"
  if (type === "isolate_network" && u.isolation60m >= b.isolationPer60m) return "fp_budget_exhausted:isolation_60m"
  return null
}

function chooseAction(e: SensorEvent): TierAType | null {
  if (e.requested_action) return e.requested_action
  if (e.target?.type === "process" && e.target.pid) return "suspend_process"
  if (e.target?.type === "file" && e.target.path) return "quarantine_artifact"
  return null
}

function subjectOf(e: SensorEvent) {
  const t = e.target
  if (!t) return {}
  const signer = typeof e.attrs?.signer_thumbprint === "string" ? e.attrs.signer_thumbprint : undefined
  return { path: t.type === "file" ? t.path : t.image, sha256: t.image_sha256, signer }
}

function engagementTool(paths: (string | undefined)[], tools: { path: string; sha256?: string }[] | undefined): boolean {
  if (!tools?.length) return false
  const c = paths.filter((p): p is string => !!p).map(canonicalPath)
  return tools.some((t) => c.includes(canonicalPath(t.path)))
}

export type Decision = {
  decision: "applied" | "ordered" | "alert_only" | "none"
  reason: string
  action_id?: string
  confidence?: number
  alerts?: AllowlistAlert[]
}

/** Evaluate one signed sensor event and (maybe) apply Tier A automatically. */
export async function respondToSensorEvent(e: SensorEvent, ref: { seq: number; hash?: string } | null, deps: LaneDeps = {}): Promise<Decision> {
  const now = deps.now ?? Date.now()
  const p = deps.policy ?? loadPolicy()
  const { state: s, tampered } = loadState()
  const tag = { alert_seq: ref?.seq ?? null, rule_id: e.rule_id ?? null, sensor_id: e.sensor_id, host: e.host }

  // acknowledgements from a remote contain executor
  if (e.action_id && typeof e.attrs?.action_result === "string") {
    const a = s.actions.find((x) => x.action_id === e.action_id && x.sensor_id === e.sensor_id)
    if (a && (a.status === "ordered" || a.status === "delivered")) {
      a.status = e.attrs.action_result === "applied" ? "applied" : "failed"
      if (a.status === "failed") a.error = String(e.attrs.action_error ?? "remote_failed").slice(0, 200)
      audit("action_ack", { action_id: a.action_id, status: a.status, ...tag }, now)
      saveState(s)
    }
    return { decision: "none", reason: "action_ack" }
  }
  if (e.category === "heartbeat") {
    if (e.attrs?.witness_ok === true) {
      s.witness_last_ok = now
      saveState(s)
    }
    await tickLeases(deps)
    return { decision: "none", reason: "heartbeat" }
  }
  const finish = (d: Decision, extra: Record<string, unknown> = {}) => {
    audit(d.decision === "applied" || d.decision === "ordered" ? "tier_a_action" : "tier_a_decision", { ...tag, ...d, ...extra, policy_hash: policyHash(p) }, now)
    saveState(s)
    return d
  }
  const type = chooseAction(e)
  if (!type) return finish({ decision: "none", reason: "no_tier_a_action_for_target" })

  // 1. persistent operator allowlist (never touched by Tier A, even outside engagement)
  const subj = subjectOf(e)
  const al = matchAllowlist(subj)
  for (const a of al.alerts) flag(s, now, a.alert, a.detail, "critical")
  if (al.match) return finish({ decision: "alert_only", reason: "allowlisted_suppressed", alerts: al.alerts }, { allowlist_entry: al.match.id })

  // 2. engagement relaxation: allowlisted/engagement tools' children and dropped files
  const eng = engagementState(now)
  if (!eng.active && eng.tamper) flag(s, now, "engagement_tamper", eng.reason, "critical")
  if (eng.active) {
    const parent = e.target?.parent_image
    const dropper = typeof e.attrs?.dropped_by === "string" ? e.attrs.dropped_by : undefined
    const related = [parent, dropper].filter((x): x is string => !!x)
    const relatedAllowlisted = related.some((r) => matchAllowlist({ path: r }).match) || engagementTool([subj.path, ...related], eng.attestation.tools)
    if (relatedAllowlisted) return finish({ decision: "alert_only", reason: "engagement_suppressed", alerts: al.alerts }, { engagement_id: eng.attestation.engagement_id })
  }

  // 3. Tier A gate
  const g = tierAGate(e, p)
  if (!g.pass) return finish({ decision: "alert_only", reason: g.reason, confidence: g.confidence })

  // 4. veto list (protected processes / paths) → alert-only + Tier B escalation flag
  const t = e.target ?? ({} as NonNullable<SensorEvent["target"]>)
  const local = e.host.toLowerCase() === localHostName(deps)
  const vetoed =
    (type === "suspend_process" && ((local && isProtectedPid(t.pid)) || isProtectedImage(t.image))) ||
    (type === "quarantine_artifact" && isProtectedPath(t.path))
  if (vetoed) {
    flag(s, now, "vetoed_target_escalate_tier_b", `${type} on protected target ${t.image ?? t.path ?? t.pid}`)
    return finish({ decision: "alert_only", reason: "vetoed_protected_target", confidence: g.confidence })
  }

  // 5. engagement: host-wide isolation suppressed
  if (type === "isolate_network" && eng.active) return finish({ decision: "alert_only", reason: "engagement_isolation_suppressed", confidence: g.confidence }, { engagement_id: eng.attestation.engagement_id })
  if (type === "isolate_network" && s.actions.some((a) => a.type === "isolate_network" && a.host === e.host && ["applied", "ordered", "delivered"].includes(a.status))) {
    return finish({ decision: "alert_only", reason: "already_isolated", confidence: g.confidence })
  }

  // 6. FP budget (a tampered ledger fails closed)
  if (tampered) {
    flag(s, now, "response_ledger_tampered", "lane state signature invalid; Tier A denied until Commander reset", "critical")
    return finish({ decision: "alert_only", reason: "ledger_tampered_fail_closed", confidence: g.confidence })
  }
  const denied = budgetDenied(s, p, type, now)
  if (denied) {
    flag(s, now, "fp_budget_exhausted", `${denied} (${type}, rule ${e.rule_id})`)
    return finish({ decision: "alert_only", reason: denied, confidence: g.confidence })
  }

  // 7. apply (local) or order (remote contain executor)
  const rec: ActionRecord = {
    schema: "heimdall.action.v1",
    action_id: `act_${crypto.randomUUID()}`,
    tier: "A",
    type,
    status: local ? "applied" : "ordered",
    host: e.host,
    sensor_id: e.sensor_id,
    local,
    target: { ...t },
    applied_at: now,
    expires_at:
      type === "suspend_process" ? now + (e.known_bad ? p.suspend.knownBadMaxMs : p.suspend.maxMs) : type === "isolate_network" ? now + p.isolation.timeoutMinutes * 60_000 : null,
    held: false,
    alert: { seq: ref?.seq ?? null, rule_id: e.rule_id, severity: e.severity, confidence: g.confidence, sources: distinctSources(e), summary: e.summary },
    policy_hash: policyHash(p),
  }
  if (local) {
    const ex = deps.executor ?? defaultExecutor()
    try {
      if (type === "suspend_process") await ex.suspend({ pid: t.pid!, start_time: t.start_time, image: t.image })
      else if (type === "quarantine_artifact") {
        const q = await ex.quarantine(t.path!, path.join(responseDir(), "quarantine", rec.action_id), t.image_sha256)
        rec.quarantine = { copy: q.copy, sha256: q.sha256, original_mode: q.originalMode }
      } else await ex.isolate({ witnessHost: p.witness.host, witnessPort: p.witness.port, managementHosts: p.managementHosts })
    } catch (err) {
      rec.status = "failed"
      rec.error = err instanceof Error ? err.message : String(err)
    }
  }
  s.actions.push(rec)
  if (rec.status === "failed") {
    flag(s, now, "tier_a_action_failed", `${type}: ${rec.error}`)
    return finish({ decision: "alert_only", reason: `action_failed:${rec.error}`, action_id: rec.action_id, confidence: g.confidence }, { action: rec })
  }
  recordIdsThreat({ severity: "critical", source: "heimdall-response", message: `Tier A ${type} ${local ? "applied" : "ordered"} (${rec.action_id}) — ${e.summary}`.slice(0, 400), blocked: true })
  return finish({ decision: local ? "applied" : "ordered", reason: "tier_a", action_id: rec.action_id, confidence: g.confidence }, { action: rec })
}

async function reverseRecord(s: LaneState, a: ActionRecord, by: string, why: string, deps: LaneDeps, now: number): Promise<{ ok: boolean; error?: string }> {
  if (!["applied", "ordered", "delivered"].includes(a.status)) return { ok: false, error: `not_active:${a.status}` }
  const revType = a.type === "suspend_process" ? "resume_process" : a.type === "quarantine_artifact" ? "restore_artifact" : a.type === "isolate_network" ? "lift_isolation" : null
  if (!revType) return { ok: false, error: "not_reversible" }
  if (a.local) {
    const ex = deps.executor ?? defaultExecutor()
    const t = a.target as { pid?: number; start_time?: string; image?: string; path?: string }
    try {
      if (a.type === "suspend_process") await ex.resume({ pid: t.pid!, start_time: t.start_time, image: t.image })
      else if (a.type === "quarantine_artifact") await ex.restore(t.path!, a.quarantine!.original_mode)
      else await ex.liftIsolation()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // a vanished process cannot stay suspended — treat as reversed, but record it
      if (!(a.type === "suspend_process" && msg === "process_not_found")) {
        audit("reversal_failed", { action_id: a.action_id, by, why, error: msg }, now)
        flag(s, now, "reversal_failed", `${a.action_id}: ${msg}`, "critical")
        return { ok: false, error: msg }
      }
    }
  } else {
    // remote: queue the reversal order for the contain executor
    s.actions.push({ ...a, action_id: `act_${crypto.randomUUID()}`, type: revType, status: "ordered", applied_at: now, expires_at: null, reverses: a.action_id, held: false })
  }
  a.status = why === "manual" ? "reversed" : "expired"
  a.reversed_at = now
  a.reversed_by = by
  audit("tier_a_reversed", { action_id: a.action_id, type: revType, by, why }, now)
  return { ok: true }
}

/** One-step reversal of a Tier A action (approver principal at the route). */
export async function reverseAction(actionId: string, by: string, deps: LaneDeps = {}) {
  const now = deps.now ?? Date.now()
  const { state: s } = loadState()
  const a = s.actions.find((x) => x.action_id === actionId && x.tier === "A" && !x.reverses)
  if (!a) return { ok: false, status: 404, error: "not_found" }
  const r = await reverseRecord(s, a, by, "manual", deps, now)
  saveState(s)
  return r.ok ? { ok: true, status: 200 } : { ok: false, status: 409, error: r.error }
}

/** Owner confirmation: hold an isolation past its timeout (witness-loss expiry still applies). */
export function holdIsolation(actionId: string, by: string, now = Date.now()) {
  const { state: s } = loadState()
  const a = s.actions.find((x) => x.action_id === actionId && x.type === "isolate_network" && ["applied", "ordered", "delivered"].includes(x.status))
  if (!a) return { ok: false, status: 404, error: "not_found_or_not_active" }
  a.held = true
  audit("isolation_held", { action_id: actionId, by }, now)
  saveState(s)
  return { ok: true, status: 200 }
}

/** Lease processing: suspend auto-resume, isolation timeout / witness-loss auto-lift. */
export async function tickLeases(deps: LaneDeps = {}) {
  const now = deps.now ?? Date.now()
  const p = deps.policy ?? loadPolicy()
  const { state: s, tampered } = loadState()
  if (tampered) return { ok: false, error: "ledger_tampered" }
  const done: string[] = []
  for (const a of [...s.actions]) {
    if (a.tier !== "A" || a.reverses || !["applied", "ordered", "delivered"].includes(a.status)) continue
    if (a.type === "suspend_process" && a.expires_at && now >= a.expires_at) {
      if ((await reverseRecord(s, a, "lease", "suspend_lease_expired", deps, now)).ok) done.push(`${a.action_id}:suspend_lease_expired`)
    } else if (a.type === "isolate_network") {
      const lastContact = Math.max(a.applied_at, s.witness_last_ok ?? 0)
      if (now - lastContact >= p.isolation.witnessLostExpireMinutes * 60_000) {
        if ((await reverseRecord(s, a, "lease", "isolation_lifted_witness_lost", deps, now)).ok) {
          flag(s, now, "isolation_lifted_witness_lost", a.action_id, "medium")
          done.push(`${a.action_id}:isolation_lifted_witness_lost`)
        }
      } else if (!a.held && a.expires_at && now >= a.expires_at) {
        if (p.isolation.onTimeout === "auto-lift") {
          if ((await reverseRecord(s, a, "lease", "isolation_lifted_timeout", deps, now)).ok) done.push(`${a.action_id}:isolation_lifted_timeout`)
        } else if (!s.flags.some((f) => f.flag === "isolation_timeout_hold" && f.detail === a.action_id)) {
          flag(s, now, "isolation_timeout_hold", a.action_id)
        }
      }
    }
  }
  saveState(s)
  return { ok: true, processed: done }
}

/** Tier B: irreversible / high-impact. Commander token required, never automatic. */
export async function tierB(
  type: TierBType,
  target: { pid?: number; start_time?: string; image?: string; path?: string; host?: string },
  token: string | null | undefined,
  ref: string | null,
  by: string,
  deps: LaneDeps = {},
) {
  const now = deps.now ?? Date.now()
  if (type === "wipe" || type === "config_change") return { ok: false, status: 501, error: `tier_b_${type}_not_implemented` }
  const tgt = type === "kill_process" ? `pid:${target.pid}:${target.start_time ?? ""}` : `path:${target.path}`
  if (type === "kill_process" && !(Number.isInteger(target.pid) && (target.pid as number) > 0)) return { ok: false, status: 400, error: "pid_required" }
  if (type === "delete_file" && !(typeof target.path === "string" && path.isAbsolute(target.path))) return { ok: false, status: 400, error: "absolute_path_required" }
  const v = verifyCommanderToken(token, { action: `heimdall.tier_b.${type}`, target: tgt, ref }, now)
  if (!v.ok) {
    audit("tier_b_refused", { type, tgt, by, error: v.error }, now)
    return { ok: false, status: 403, error: `commander_token_${v.error}` }
  }
  const host = (target.host ?? localHostName(deps)).toLowerCase()
  if (host !== localHostName(deps)) return { ok: false, status: 501, error: "remote_tier_b_not_supported_use_contain_executor" }
  if (type === "kill_process" && isProtectedPid(target.pid)) return { ok: false, status: 403, error: "refuse_kill_hub_or_system_pid" }
  if (type === "delete_file" && isProtectedPath(target.path)) return { ok: false, status: 403, error: "refuse_delete_protected_path" }
  const ex = deps.executor ?? defaultExecutor()
  const { state: s } = loadState()
  const rec: ActionRecord = {
    schema: "heimdall.action.v1",
    action_id: `act_${crypto.randomUUID()}`,
    tier: "B",
    type,
    status: "applied",
    host,
    sensor_id: "hub",
    local: true,
    target: { ...target },
    applied_at: now,
    expires_at: null,
    held: false,
    alert: { seq: null },
    policy_hash: policyHash(deps.policy ?? loadPolicy()),
  }
  try {
    if (type === "kill_process") await ex.kill({ pid: target.pid!, start_time: target.start_time, image: target.image })
    else await ex.deleteFile(target.path!)
  } catch (err) {
    rec.status = "failed"
    rec.error = err instanceof Error ? err.message : String(err)
  }
  s.actions.push(rec)
  audit("tier_b_action", { ...rec, by, commander_nonce_consumed: true, ref }, now)
  saveState(s)
  return rec.status === "applied" ? { ok: true, status: 200, action_id: rec.action_id } : { ok: false, status: 500, error: rec.error }
}

/** Commander-gated FP budget reset (also clears a tampered ledger after review). */
export function resetFpBudget(token: string | null | undefined, by: string, now = Date.now()) {
  const v = verifyCommanderToken(token, { action: "heimdall.reset_fp_budget", target: "fp_budget" }, now)
  if (!v.ok) return { ok: false, status: 403, error: `commander_token_${v.error}` }
  const { state: s, tampered } = loadState()
  s.budget_reset_at = now
  audit("fp_budget_reset", { by, ledger_was_tampered: tampered }, now)
  saveState(s)
  return { ok: true, status: 200 }
}

/** Contain-executor pull: pending orders for one sensor, marked delivered. */
export function takeOrders(sensorId: string, now = Date.now()) {
  const { state: s, tampered } = loadState()
  if (tampered) return []
  const out = s.actions.filter((a) => a.sensor_id === sensorId && a.status === "ordered")
  for (const a of out) a.status = "delivered"
  if (out.length) {
    audit("orders_delivered", { sensor_id: sensorId, action_ids: out.map((a) => a.action_id) }, now)
    saveState(s)
  }
  return out
}

export function laneSnapshot(now = Date.now()) {
  const p = loadPolicy()
  const { state: s, tampered } = loadState()
  const eng = engagementState(now)
  return {
    policy: p,
    policy_hash: policyHash(p),
    ledger_tampered: tampered,
    active: s.actions.filter((a) => ["applied", "ordered", "delivered"].includes(a.status) && a.tier === "A" && !a.reverses),
    recent: s.actions.slice(-50),
    budget: { used: budgetUsage(s, now), limits: p.fpBudget, reset_at: s.budget_reset_at },
    witness: { configured: p.witness.host != null, host: p.witness.host, last_ok: s.witness_last_ok },
    engagement: eng.active ? { active: true, engagement_id: eng.attestation.engagement_id, expires_at: new Date(eng.expires_at).toISOString() } : { active: false, reason: eng.reason },
    flags: s.flags.slice(-50),
  }
}

let registered = false
export function registerResponseLane(): void {
  if (registered) return
  registered = true
  setSensorResponseHook(async (e, ref) => respondToSensorEvent(e, ref) as unknown as Record<string, unknown>)
}
