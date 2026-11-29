/**
 * Types for lib/compute-fabric/engine.mjs.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export interface EngineProvider {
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
  wire: string
  baseUrl: string | null
  note: string
}

export interface PolicyDecisionPlain {
  verdict: "allow" | "deny" | "needs-approval" | "frozen"
  reason: string
}

export function setEngineDataDir(dir: string | null): void
export const DEFAULT_POLICY_TIMEOUT_MS: number
export function setPolicyHook(fn: ((request: Record<string, unknown>) => PolicyDecisionPlain | Promise<PolicyDecisionPlain>) | null): void
export function getPolicyHook(): ((request: Record<string, unknown>) => PolicyDecisionPlain | Promise<PolicyDecisionPlain>) | null
export function setPolicyTimeoutMs(ms: number | null): void
export function policyTimeoutMs(explicit?: number): number
export function defaultPolicy(request: Record<string, unknown>): PolicyDecisionPlain
export function classifyPolicyResult(out: unknown): PolicyDecisionPlain
export function consultPolicy(request: Record<string, unknown>, opts?: { timeoutMs?: number }): Promise<PolicyDecisionPlain>
export function ollamaBase(env: Record<string, string | undefined>, override?: string | null): string
export function providerSpecs(): string[]
export function findSpec(id: string): { id: string; legacyId: string; wire: string } | null
export function listProviders(env?: Record<string, string | undefined>, ollama?: { reachable?: boolean; baseUrl?: string | null }): EngineProvider[]
export function resolveProvider(id: string, env?: Record<string, string | undefined>, ollama?: { reachable?: boolean; baseUrl?: string | null }): EngineProvider | null
export function adapterHttpConfig(provider: string, env?: Record<string, string | undefined>): { configured: boolean; baseUrl: string | null; keyEnvName: string | null; key: string | null; url: string | null }
export function planProvider(input: Record<string, unknown>): Record<string, unknown>
export function probeHermes(env?: Record<string, string | undefined>, fetchImpl?: typeof fetch): Promise<{ ok: boolean; readiness: string; status: string; models: string[]; error: string | null; baseUrl: string | null }>
export function dispatchChat(opts: Record<string, unknown>): Promise<Record<string, unknown>>
export function appendExecutionReceipt(receipt: Record<string, unknown>, env?: Record<string, string | undefined>): Record<string, unknown>
export function newRequestId(): string
