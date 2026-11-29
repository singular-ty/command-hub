/**
 * Pure status rules for the local AI stack probe.
 * online   — answered within the latency budget and is not partially failing
 * degraded — reachable, but slow or partially failing (HTTP 4xx/5xx other than a
 *            fast auth gate, empty Ollama model list, non-JSON Whisper health)
 * offline  — timeout or no connection. Never promoted to online.
 *
 * A fast HTTP 401/403 is online: the process answered and enforced auth.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type StackStatus = "online" | "degraded" | "offline"

export const DEFAULT_DEGRADED_MS = 1500
export const DEFAULT_TIMEOUT_MS = 2000

export function classifyHttpProbe(input: {
  httpStatus: number | null
  latencyMs: number
  error: "timeout" | "network" | null
  partial: boolean
  degradedMs: number
}): StackStatus {
  if (input.error || input.httpStatus == null) return "offline"
  if (input.httpStatus >= 500) return "degraded"
  if (input.httpStatus === 401 || input.httpStatus === 403) {
    return input.latencyMs >= input.degradedMs ? "degraded" : "online"
  }
  if (input.httpStatus >= 300) return "degraded"
  if (input.partial) return "degraded"
  if (input.latencyMs >= input.degradedMs) return "degraded"
  return "online"
}

export function classifyTcpProbe(input: {
  ok: boolean
  latencyMs: number
  error: "timeout" | "network" | null
  degradedMs: number
}): StackStatus {
  if (!input.ok || input.error) return "offline"
  if (input.latencyMs >= input.degradedMs) return "degraded"
  return "online"
}

/** Hub down, or every service down, is offline. A mixed or slow stack is degraded. */
export function overallStatus(services: Record<string, StackStatus>): StackStatus {
  const values = Object.values(services)
  if (values.length === 0) return "offline"
  if (values.every((s) => s === "online")) return "online"
  if (services.hub === "offline" || values.every((s) => s === "offline")) return "offline"
  return "degraded"
}
