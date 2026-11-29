/**
 * Route log — every model-call decision is recorded with the chosen target
 * and the reason. Prompt bodies and API keys are never written.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendJsonl, readJsonl, routeLogPath } from "./store"
import type { PrivacyPolicy, RouteDecision } from "./types"

export type PolicyVerdict = "allow" | "deny" | "needs-approval" | "frozen"

export interface ExecutionReceipt {
  recordType: "execution"
  at: number
  requestId: string
  callerId: string
  providerId: string | null
  model: string | null
  nodeId: string | null
  privacy: PrivacyPolicy
  classification: string
  locality: "local" | "remote" | null
  billing: "unmetered" | "metered" | null
  verdict: PolicyVerdict
  /** Measured time to the first token. Null when the call did not stream a token. */
  ttftMs: number | null
  /** Measured wall time for the call. */
  totalMs: number
  outcome: "completed" | "cancelled" | "error" | "policy_denied" | "denied" | "needs-approval" | "frozen" | "not_configured" | "model_required" | "runtime_unreachable"
  streamed: boolean
  /** Ollama digest from a successful model pull, when the stream reported one. */
  digest?: string | null
}

export function recordRoute(decision: RouteDecision, env?: Record<string, string | undefined>): RouteDecision {
  appendJsonl(routeLogPath(env), decision)
  return decision
}

export function recordReceipt(receipt: ExecutionReceipt, env?: Record<string, string | undefined>): ExecutionReceipt {
  appendJsonl(routeLogPath(env), receipt)
  return receipt
}

function isExecution(row: { recordType?: string }): boolean {
  return row?.recordType === "execution"
}

export function listRoutes(limit = 100, env?: Record<string, string | undefined>): RouteDecision[] {
  const all = readJsonl<RouteDecision & { recordType?: string }>(routeLogPath(env)).filter((row) => !isExecution(row))
  if (limit <= 0) return all
  return all.slice(-limit)
}

export function listReceipts(limit = 100, env?: Record<string, string | undefined>): ExecutionReceipt[] {
  const all = readJsonl<ExecutionReceipt>(routeLogPath(env)).filter((row) => row.recordType === "execution")
  if (limit <= 0) return all
  return all.slice(-limit)
}

export function routesForRequest(requestId: string, env?: Record<string, string | undefined>): RouteDecision[] {
  return readJsonl<RouteDecision>(routeLogPath(env)).filter((r) => r.requestId === requestId)
}
