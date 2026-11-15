/**
 * GhostRelay — provider adapters behind the local-first route policy.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ModelCapability, PrivacyPolicy, RouteDecision } from "@/lib/compute-fabric/types"
import type { RouteRequest } from "@/lib/compute-fabric/policy"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type AdapterStatus = "probed" | "configured" | "not_configured" | "unreachable"

export type AdapterKind =
  | "ollama"
  | "runpod"
  | "openai-compatible"
  | "openai"
  | "xai"
  | "groq"
  | "anthropic"
  | "openrouter"
  | "venice"

export interface ProviderAdapter {
  id: string
  label: string
  kind: AdapterKind
  capabilities: ModelCapability[]
  status: AdapterStatus
  configured: boolean
  baseUrl: string | null
  /** Env var NAMES only — never values. */
  envNames: string[]
  apiKeyPresent: boolean
  models: string[]
  note: string
}

export interface GhostRelaySnapshot {
  ok: true
  service: "ghostrelay"
  generatedAt: number
  adapters: ProviderAdapter[]
  lastRoute: RouteDecision | null
  note: string
  hold: typeof HOLD
  lattice_sync: false
}

export type RouteClass = "private" | "fast" | "deep" | "vision" | "gpu-heavy"

export interface GhostRelayRouteRequest extends RouteRequest {
  /** Role-map route class. When omitted, the existing local-first privacy policy applies. */
  routeClass?: RouteClass
  /** If any tag is "private", the payload never leaves local, even with privacy=remote-ok. */
  contextTags?: string[]
}

export const ROUTE_CLASSES: RouteClass[] = ["private", "fast", "deep", "vision", "gpu-heavy"]
