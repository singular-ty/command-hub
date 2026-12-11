/**
 * Bridge crossings for a scheduled action. Local fabric enqueue with no bridge
 * does not call checkBridge. remote-ok is a model/call_remote crossing.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { checkBridge } from "@/lib/echonexus/bridge-policy"
import type { Env, PulsarSchedule } from "./types"

export interface Crossing {
  via: "bridge" | "remote"
  bridge: string
  action: string
  args: unknown
  approvalId?: string
}

export interface GateOutcome {
  verdict: "permitted" | "denied" | "approval_required"
  bridge: string | null
  action: string | null
  reason: string
  approvalId: string | null
  via: "bridge" | "remote" | null
}

export function crossingsFor(schedule: PulsarSchedule): Crossing[] {
  const out: Crossing[] = []
  if (schedule.bridge) {
    out.push({
      via: "bridge",
      bridge: schedule.bridge.bridge,
      action: schedule.bridge.action,
      args: schedule.bridge.args,
      approvalId: schedule.bridge.approvalId ?? undefined,
    })
  }
  const remoteDup = schedule.bridge?.bridge === "model" && schedule.bridge.action === "call_remote"
  if (schedule.work.privacy === "remote-ok" && !remoteDup) {
    out.push({
      via: "remote",
      bridge: "model",
      action: "call_remote",
      args: {
        scheduleId: schedule.id,
        type: schedule.work.type,
        privacy: "remote-ok",
        capability: schedule.work.capability,
        model: schedule.work.modelPreference,
      },
      approvalId: schedule.remoteApprovalId ?? undefined,
    })
  }
  return out
}

function remember(schedule: PulsarSchedule, crossing: Crossing, approvalId: string): void {
  if (crossing.via === "bridge" && schedule.bridge) schedule.bridge.approvalId = approvalId
  if (crossing.via === "remote") schedule.remoteApprovalId = approvalId
}

function clearApprovals(schedule: PulsarSchedule): void {
  if (schedule.bridge) schedule.bridge.approvalId = null
  schedule.remoteApprovalId = null
}

/** Calls the real default-deny policy. Mutates stored approval ids on `schedule`. */
export function gateSchedule(schedule: PulsarSchedule, env?: Env): GateOutcome {
  const crossings = crossingsFor(schedule)
  if (crossings.length === 0) {
    return { verdict: "permitted", bridge: null, action: null, reason: "no_bridge", approvalId: null, via: null }
  }
  for (const crossing of crossings) {
    const decision = checkBridge(
      crossing.bridge,
      crossing.action,
      { subject: "pulsar", args: crossing.args, approvalId: crossing.approvalId },
      { env },
    )
    if (decision.verdict === "permitted") continue
    if (decision.approvalId) remember(schedule, crossing, decision.approvalId)
    return {
      verdict: decision.verdict,
      bridge: crossing.bridge,
      action: crossing.action,
      reason: decision.reason,
      approvalId: decision.approvalId ?? null,
      via: crossing.via,
    }
  }
  clearApprovals(schedule)
  return {
    verdict: "permitted",
    bridge: crossings[0].bridge,
    action: crossings[0].action,
    reason: "permitted",
    approvalId: null,
    via: crossings[0].via,
  }
}
