/**
 * GhostRelay — provider adapters behind the local-first route policy.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ModelCapability, RouteDecision } from "@/lib/compute-fabric/types"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type AdapterStatus = "probed" | "configured" | "not_configured" | "unreachable"

export type AdapterKind =
  | "ollama"
  | "runpod"
  | "openai-compatible"
  | "openai"
  | "xai"
  | "groq"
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
