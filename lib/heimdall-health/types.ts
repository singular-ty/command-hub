/**
 * Heimdall health / service control types.
 * Measured probes only. Restarts never auto-kill a process.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 */

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type ServiceStatus = "probed" | "offline" | "not_configured" | "unknown"

export type ServiceId =
  | "hub-process"
  | "ollama"
  | "signalframe-bus"
  | "compute-fabric"
  | "ghostlight-vault"

export interface ServiceProbe {
  id: ServiceId
  label: string
  status: ServiceStatus
  reachable: boolean
  lastHeartbeatAt: number | null
  heartbeatExpiresAt: number | null
  latencyMs: number | null
  detail: string
  error: string | null
}

export type RestartOutcome = "pending" | "approved_not_executed" | "denied" | "cancelled"

export interface RestartAction {
  id: string
  serviceId: ServiceId
  requestedAt: number
  requestedBy: string
  commanderApproved: boolean
  approvedAt: number | null
  approvedBy: string | null
  executed: false
  outcome: RestartOutcome
  reason: string
}

export interface HealthSnapshot {
  ok: true
  service: "heimdall-health"
  generatedAt: number
  heartbeatTtlMs: number
  services: ServiceProbe[]
  restarts: RestartAction[]
  note: string
  hold: typeof HOLD
  lattice_sync: false
}
