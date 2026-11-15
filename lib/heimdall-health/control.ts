/**
 * Commander-approved restart actions. No auto-kill: even an approved restart
 * is recorded, not executed as a process signal.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { listRestartActions, saveRestartActions } from "./store"
import type { RestartAction, ServiceId } from "./types"
import { probeAllServices, type HealthHooks } from "./probe"
import type { HealthSnapshot } from "./types"
import { HOLD } from "./types"
import { heartbeatTtlMs } from "@/lib/compute-fabric/nodes"

const VALID_SERVICES: ServiceId[] = [
  "hub-process",
  "ollama",
  "signalframe-bus",
  "compute-fabric",
  "ghostlight-vault",
]

export function isServiceId(id: string): id is ServiceId {
  return (VALID_SERVICES as string[]).includes(id)
}

export function requestRestart(
  serviceId: ServiceId,
  requestedBy = "operator",
  env?: Record<string, string | undefined>,
  now = Date.now(),
): RestartAction {
  const action: RestartAction = {
    id: randomUUID(),
    serviceId,
    requestedAt: now,
    requestedBy: requestedBy.slice(0, 64),
    commanderApproved: false,
    approvedAt: null,
    approvedBy: null,
    executed: false,
    outcome: "pending",
    reason: `restart requested for ${serviceId}; waiting for an explicit commander approval. Auto-kill is disabled.`,
  }
  saveRestartActions([...listRestartActions(env), action], env)
  return action
}

/**
 * Approve a pending restart. Requires commanderApproved === true.
 * Never sends SIGKILL/SIGTERM or otherwise kills a process.
 */
export function approveRestart(
  actionId: string,
  opts: { commanderApproved: boolean; approvedBy?: string },
  env?: Record<string, string | undefined>,
  now = Date.now(),
): RestartAction | { ok: false; error: string } {
  const actions = listRestartActions(env)
  const idx = actions.findIndex((a) => a.id === actionId)
  if (idx < 0) return { ok: false, error: "restart action not found" }
  const current = actions[idx]
  if (current.outcome !== "pending") {
    return { ok: false, error: `action already ${current.outcome}` }
  }
  if (!opts.commanderApproved) {
    const denied: RestartAction = {
      ...current,
      commanderApproved: false,
      approvedAt: now,
      approvedBy: (opts.approvedBy || "operator").slice(0, 64),
      executed: false,
      outcome: "denied",
      reason: "denied — commanderApproved was not true. No process signal was sent.",
    }
    actions[idx] = denied
    saveRestartActions(actions, env)
    return denied
  }
  const approved: RestartAction = {
    ...current,
    commanderApproved: true,
    approvedAt: now,
    approvedBy: (opts.approvedBy || "commander").slice(0, 64),
    executed: false,
    outcome: "approved_not_executed",
    reason:
      "commander approved, but auto-kill is disabled. No process was signalled. Restart the named service yourself if it is down.",
  }
  actions[idx] = approved
  saveRestartActions(actions, env)
  return approved
}

export async function healthSnapshot(hooks?: HealthHooks): Promise<HealthSnapshot> {
  const env = hooks?.env ?? process.env
  const now = hooks?.now ? hooks.now() : Date.now()
  const services = await probeAllServices(hooks)
  return {
    ok: true,
    service: "heimdall-health",
    generatedAt: now,
    heartbeatTtlMs: heartbeatTtlMs(env),
    services,
    restarts: listRestartActions(env),
    note: "Measured probes only. Restarts require an explicit commander approval and never auto-kill a process.",
    hold: HOLD,
    lattice_sync: false,
  }
}
