/**
 * Route log — every model-call decision is recorded with the chosen target
 * and the reason. Prompt bodies and API keys are never written.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendJsonl, readJsonl, routeLogPath } from "./store"
import type { RouteDecision } from "./types"

export function recordRoute(decision: RouteDecision, env?: Record<string, string | undefined>): RouteDecision {
  appendJsonl(routeLogPath(env), decision)
  return decision
}

export function listRoutes(limit = 100, env?: Record<string, string | undefined>): RouteDecision[] {
  const all = readJsonl<RouteDecision>(routeLogPath(env))
  if (limit <= 0) return all
  return all.slice(-limit)
}

export function routesForRequest(requestId: string, env?: Record<string, string | undefined>): RouteDecision[] {
  return readJsonl<RouteDecision>(routeLogPath(env)).filter((r) => r.requestId === requestId)
}
