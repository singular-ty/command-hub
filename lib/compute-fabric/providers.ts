/**
 * Single provider registry. External/metered providers stay unavailable until
 * their env is set. hermes-local stays "exists, not enabled" until a live probe.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { listProviders as listRaw, probeHermes as probeRaw, resolveProvider as resolveRaw } from "./engine.mjs"

export interface FabricProvider {
  id: string
  aliases: string[]
  legacyId: string
  label: string
  locality: "local" | "remote"
  billing: "unmetered" | "metered"
  status: "available" | "unavailable" | "unreachable"
  readiness: string
  capabilities: string[]
  envNames: string[]
  keyPresent: boolean
  baseUrl: string | null
  note: string
}

export interface OllamaProbeHint {
  reachable?: boolean
  baseUrl?: string | null
}

export function listProviders(env: Record<string, string | undefined> = process.env, ollama?: OllamaProbeHint): FabricProvider[] {
  return listRaw(env, ollama) as FabricProvider[]
}

export function resolveProvider(id: string, env: Record<string, string | undefined> = process.env, ollama?: OllamaProbeHint): FabricProvider | null {
  return resolveRaw(id, env, ollama) as FabricProvider | null
}

export interface HermesProbe {
  ok: boolean
  readiness: string
  status: string
  models: string[]
  error: string | null
  baseUrl: string | null
}

/** Live GET /models. Unavailable unless HERMES_API_BASE_URL and HERMES_API_KEY are set and the body is JSON. */
export function probeHermes(env: Record<string, string | undefined> = process.env, fetchImpl?: typeof fetch): Promise<HermesProbe> {
  return probeRaw(env, fetchImpl) as Promise<HermesProbe>
}
