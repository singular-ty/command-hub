/**
 * Compute fabric — public barrel.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export { HOLD } from "./types"
export type {
  Maturity,
  NodeReachability,
  NodeRole,
  RuntimeKind,
  ModelPresence,
  ModelCapability,
  PrivacyPolicy,
  RouteOutcome,
  DeclaredHardware,
  CpuProbe,
  RamProbe,
  GpuDevice,
  GpuProbe,
  RuntimeEndpoint,
  NodeCapability,
  FabricNode,
  ModelRecord,
  RouteTarget,
  RouteDecision,
  ArtifactRecord,
  ArtifactReference,
  JobProvenance,
  FabricJobStatus,
  FabricJob,
  RunPodAdapterStatus,
  FabricSnapshot,
} from "./types"

export {
  probeCpu,
  probeRam,
  probeGpu,
  probeOsPrettyName,
  probeHostname,
  probeRuntimes,
  probeRuntime,
  runtimeTargets,
  extractModelNames,
  healthUrl,
  stripSlash,
  DEFAULT_OLLAMA,
  DEFAULT_LM_STUDIO,
  HEALTH_TIMEOUT_MS,
} from "./probe"
export type { ProbeHooks, HttpProbeResult } from "./probe"

export {
  LOCAL_NODE_ID,
  RETIRED_NOTE,
  CONFIGURED_NOT_REACHABLE,
  RETIRED_NODES,
  retiredNodes,
  isActiveNode,
  parseNodeConfig,
  parseNodeConfigList,
  loadNodeConfigs,
  buildConfiguredNode,
  probeLocalCapability,
  buildLocalNode,
  listNodes,
  getNode,
  DEFAULT_HEARTBEAT_TTL_MS,
  heartbeatTtlMs,
  applyHeartbeatExpiry,
  recordHeartbeat,
} from "./nodes"
export type { NodeConfig } from "./nodes"

export {
  DECLARED_MODEL_ROSTER,
  normalizeModelKey,
  inferCapabilities,
  matchesDeclared,
  modelsFromNodes,
  modelsFedByRegistry,
  modelListFromNodes,
  listModels,
  presentModels,
  notInstalledModels,
} from "./models"
export type { DeclaredModelProfile } from "./models"

export { setFabricDataDirForTests, fabricDataDir, routeLogPath, jobLogPath, artifactIndexPath, artifactDir } from "./store"

export {
  RUNPOD_ENDPOINT_ENVS,
  RUNPOD_API_KEY_ENV,
  resolveRunPodEndpoint,
  runPodStatus,
  runPodChatUrl,
  runPodChat,
  parseChatBody,
} from "./runpod"
export type { RunPodChatRequest, RunPodChatResult } from "./runpod"

export {
  isLocalNode,
  modelMatchesPreference,
  modelServesCapability,
  pickLocalModel,
  decideRoute,
  routeAndLog,
  applyPolicy,
  setPolicyHook,
  setPolicyTimeoutMs,
} from "./policy"
export type { RouteRequest, PolicyRequest, PolicyDecision, PolicyHook } from "./policy"

export { recordRoute, recordReceipt, listRoutes, listReceipts, routesForRequest } from "./route-log"
export type { ExecutionReceipt, PolicyVerdict } from "./route-log"

export { sha256Bytes, toBytes, recordArtifact, listArtifacts, getArtifact, readArtifactBytes } from "./artifacts"
export type { ArtifactInput } from "./artifacts"

export { listFabricJobs, getFabricJob, submitFabricJob, updateFabricJob, attachRouteToJob } from "./jobs"
export type { JobSubmitInput } from "./jobs"

export { listProviders, resolveProvider, probeHermes } from "./providers"
export type { FabricProvider, HermesProbe } from "./providers"

export { executeRouted } from "./execute"
export type { ExecuteRequest, ExecuteResult } from "./execute"

export { fabricSnapshot } from "./snapshot"

export { nodeConfigPath, writeNodeConfigs, addNodeConfig } from "./nodes"
