/**
 * Pod-provider adapters — shared types (G18, 2026-11-29).
 * Real HTTP adapters for RunPod (REST v2), Vast.ai (console API v0) and Akash (Console managed-wallet API).
 * Every create is behind the spend gate + hard cap ledger (spend-cap.ts). Pods are tunnel-only:
 * the only port ever exposed is 22/tcp (SSH, key auth). Ollama inside the pod binds 127.0.0.1 and
 * is reached with `ssh -L`, never a public :11434.
 * Never returns or logs API keys.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type ProviderId = "runpod" | "vast" | "akash"

export type ProviderState = "not_configured" | "ready" | "error"

export interface ProviderEnv {
  [k: string]: string | undefined
}

export interface ProviderHooks {
  env?: ProviderEnv
  fetchImpl?: typeof fetch
  timeoutMs?: number
  cwd?: string
  now?: () => number
}

export interface GpuOffer {
  provider: ProviderId
  /** id to pass to create (RunPod gpu type id, Vast offer id, Akash GPU model) */
  offerId: string
  gpu: string
  vramGb: number | null
  count: number
  usdPerHour: number
  /** "community" | "secure" | "ondemand" | "bid" | "market-avg" */
  kind: string
  reliability?: number | null
  location?: string | null
}

export interface CreatePodRequest {
  offerId: string
  gpuCount?: number
  image?: string
  diskGb?: number
  /** hard runtime limit; the pod is reaped after this */
  maxHours: number
  /** price per hour used for the cap reservation (from the offer) */
  usdPerHour: number
  label?: string
  /** operator SSH public key (only needed for Vast/Akash; RunPod uses the account key) */
  sshPublicKey?: string
}

export interface PodHandle {
  provider: ProviderId
  podId: string
  status: string
  usdPerHour: number
  ssh: { host: string; port: number; user: string } | null
  /** ready-to-run tunnel command for the overflow ladder R1 (RUNPOD_OLLAMA_URL=http://127.0.0.1:<local>) */
  tunnelCommand: string | null
  raw?: unknown
}

export interface ProviderStatus {
  id: ProviderId
  label: string
  state: ProviderState
  keyEnv: string
  keyPresent: boolean
  note: string
  balanceUsd?: number | null
  error?: string
}

export interface ProviderResult<T> {
  ok: boolean
  status: "complete" | "not_configured" | "blocked" | "error"
  data?: T
  error?: string
  httpStatus?: number | null
}

export interface PodProvider {
  id: ProviderId
  label: string
  keyEnv: string
  status(hooks?: ProviderHooks): Promise<ProviderStatus>
  offers(opts: { gpu?: string; limit?: number }, hooks?: ProviderHooks): Promise<ProviderResult<GpuOffer[]>>
  create(req: CreatePodRequest, hooks?: ProviderHooks): Promise<ProviderResult<PodHandle>>
  get(podId: string, hooks?: ProviderHooks): Promise<ProviderResult<PodHandle>>
  destroy(podId: string, hooks?: ProviderHooks): Promise<ProviderResult<{ destroyed: true }>>
}

export const TUNNEL_LOCAL_PORT_DEFAULT = 11435

export function tunnelCommandFor(ssh: { host: string; port: number; user: string } | null, localPort = TUNNEL_LOCAL_PORT_DEFAULT): string | null {
  if (!ssh) return null
  return `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:${localPort}:127.0.0.1:11434 -p ${ssh.port} ${ssh.user}@${ssh.host}`
}
