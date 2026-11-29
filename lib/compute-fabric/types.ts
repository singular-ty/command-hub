/**
 * Compute fabric — shared types.
 *
 * RunPod is attachable/detachable extra GPU capacity. NEX, memory, policy,
 * and the operator surface stay local even if every remote endpoint disappears.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 */

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type Maturity = "DESIGNED" | "BUILT" | "TESTED" | "VALIDATED"

export type NodeReachability =
  | "probed"
  | "configured_not_reachable"
  | "retired"
  | "offline"
  | "unknown"

export type NodeRole =
  | "primary_gpu"
  | "mobile_dev"
  | "security_control"
  | "field"
  | "relay"
  | "storage"
  | "local_probe"
  | "attachable_gpu"

export type RuntimeKind = "ollama" | "lmstudio" | "llamacpp" | "vllm"

/** Add-only widening of RouteTarget.runtime for GhostRelay remote adapters. */
export type RouteRuntime = RuntimeKind | "runpod" | "groq" | "anthropic" | "openrouter" | "openai" | "openai-compatible" | "xai" | "venice"

export type ModelPresence = "present" | "not_installed"

export type ModelCapability =
  | "text"
  | "reasoning"
  | "code"
  | "vision"
  | "audio-input"
  | "speech-to-text"
  | "image-generation"
  | "embedding"
  | "multimodal"

export type PrivacyPolicy = "local-only" | "remote-ok"

export type RouteOutcome =
  | "routed_local"
  | "routed_remote"
  | "not_configured"
  | "no_capacity"
  | "policy_denied"
  | "runtime_unreachable"

export interface DeclaredHardware {
  machine: string
  cpu?: string
  gpu?: string
  os?: string
  notes?: string
}

export interface CpuProbe {
  source: "procfs" | "declared" | "unavailable"
  modelName: string | null
  architecture: string | null
  logicalCpus: number | null
  hypervisor: string | null
}

export interface RamProbe {
  source: "procfs" | "declared" | "unavailable"
  memTotalBytes: number | null
  memAvailableBytes: number | null
}

export interface GpuDevice {
  name: string
  memoryTotalMiB: number | null
  driverVersion: string | null
}

export interface GpuProbe {
  source: "nvidia-smi" | "declared" | "unavailable"
  present: boolean
  devices: GpuDevice[]
  error: string | null
}

export interface RuntimeEndpoint {
  runtime: RuntimeKind
  baseUrl: string
  reachable: boolean
  latencyMs: number | null
  models: string[]
  error: string | null
  probedAt: number
  /** Why this URL was chosen (env var name, or "default well-known port"). */
  urlSource: string
}

export interface NodeCapability {
  cpu: CpuProbe
  ram: RamProbe
  gpu: GpuProbe
  osPrettyName: string | null
  hostname: string | null
  runtimes: RuntimeEndpoint[]
}

export interface FabricNode {
  id: string
  label: string
  role: NodeRole
  declaredHardware: DeclaredHardware
  reachability: NodeReachability
  /** Human-readable, never invented as "online". */
  reachabilityNote: string
  probedAt: number | null
  lastHeartbeatAt?: number | null
  heartbeatExpiresAt?: number | null
  capability: NodeCapability | null
  maturity: Maturity
}

export interface ModelRecord {
  id: string
  name: string
  capabilities: ModelCapability[]
  presence: ModelPresence
  /** True only when presence is "present" (observed on a reachable runtime). */
  available: boolean
  runtime: RuntimeKind | null
  nodeId: string | null
  baseUrl: string | null
  parameterSize?: string
  quantization?: string
  digest?: string
  source: "probed" | "declared_roster"
  notes?: string
}

export interface RouteTarget {
  nodeId: string
  runtime: RouteRuntime
  baseUrl: string
  model: string | null
  /** GhostRelay adapter id when the target is a remote provider. */
  adapterId?: string
  /** Fabric provider id. Omitted by the historical local-first decision. */
  providerId?: string
}

export interface RouteDecision {
  at: number
  requestId: string
  capability: ModelCapability
  privacy: PrivacyPolicy
  modelPreference?: string
  chosenTarget: RouteTarget | null
  reason: string
  allowedRemote: boolean
  outcome: RouteOutcome
}

export interface ArtifactRecord {
  id: string
  sha256: string
  mime: string
  size: number
  createdAt: number
  sourceNodeId: string
  model: string | null
  storagePath: string
  label?: string
}

export interface ArtifactReference {
  artifactId: string
  sha256?: string
}

export interface JobProvenance {
  sourceNodeId: string | null
  model: string | null
  routeRequestId: string | null
  decidedAt: number | null
}

export type FabricJobStatus =
  | "queued"
  | "dispatching"
  | "running"
  | "complete"
  | "failed"
  | "cancelled"

export interface FabricJob {
  id: string
  type: string
  capability: ModelCapability
  privacy: PrivacyPolicy
  modelPreference?: string
  inputs: ArtifactReference[]
  status: FabricJobStatus
  createdAt: number
  startedAt: number | null
  finishedAt: number | null
  route: RouteDecision | null
  provenance: JobProvenance
  error: string | null
  artifactId: string | null
  resultPreview: string | null
}

export interface RunPodAdapterStatus {
  configured: boolean
  status: "ready" | "not_configured"
  endpointSet: boolean
  apiKeyPresent: boolean
  /** Env var NAMES only — never values. */
  endpointEnv: string | null
  apiKeyEnv: string | null
  baseUrl: string | null
  note: string
}

export interface FabricSnapshot {
  ok: boolean
  service: "compute-fabric"
  generatedAt: number
  localNodeId: string
  nodes: FabricNode[]
  /** Historical recovered machines. Not current inventory. */
  retiredNodes: FabricNode[]
  models: ModelRecord[]
  runpod: RunPodAdapterStatus
  routes: RouteDecision[]
  jobs: FabricJob[]
  artifacts: ArtifactRecord[]
  nodeConfigPath: string
  hold: typeof HOLD
  lattice_sync: false
}
