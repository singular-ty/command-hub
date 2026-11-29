/**
 * Local-first route policy.
 *
 * A model call never silently goes remote. local-only stays local.
 * remote-ok still prefers a local present model; RunPod is used only when
 * remote is allowed and no local model can serve the request, and only when
 * a user-supplied endpoint is configured.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { consultPolicy, defaultPolicy, setPolicyHook as setEnginePolicyHook, setPolicyTimeoutMs } from "./engine.mjs"
import { LOCAL_NODE_ID } from "./nodes"
import { resolveProvider } from "./providers"
import { recordRoute } from "./route-log"
import type {
  ModelCapability,
  ModelRecord,
  PrivacyPolicy,
  RouteDecision,
  RouteRuntime,
  RouteTarget,
  RunPodAdapterStatus,
} from "./types"

/**
 * Plain JSON only, so Heimdall's policy engine can sit behind IPC.
 * caller id, action, model/provider, data classification, local/remote.
 */
export interface PolicyRequest {
  callerId: string
  action: string
  providerId: string | null
  model: string | null
  classification: string
  locality: "local" | "remote" | null
}

/** allow, deny, or needs-approval. frozen denies every routed call. No approval token is minted here. */
export interface PolicyDecision {
  verdict: "allow" | "deny" | "needs-approval" | "frozen"
  reason: string
}

export type PolicyHook = (request: PolicyRequest) => PolicyDecision | Promise<PolicyDecision>

export function setPolicyHook(fn: PolicyHook | null): void {
  setEnginePolicyHook(fn ? (request) => fn(request as unknown as PolicyRequest) : null)
}

export { defaultPolicy, setPolicyTimeoutMs }

export interface RouteRequest {
  capability?: ModelCapability
  privacy: PrivacyPolicy
  modelPreference?: string
  requestId?: string
  callerId?: string
  providerId?: string
  contextTags?: string[]
  routeClass?: "private" | "fast" | "deep" | "vision" | "gpu-heavy"
  /** Set only after probeHermes returned ok. */
  hermesProbe?: { ok: boolean; baseUrl?: string | null }
}

export function isLocalNode(nodeId: string | null): boolean {
  return nodeId != null && nodeId !== "runpod-primary" && !nodeId.startsWith("RP-NODE-")
}

export function modelMatchesPreference(name: string, preference: string): boolean {
  const a = name.trim().toLowerCase()
  const b = preference.trim().toLowerCase()
  if (!a || !b) return false
  return a === b || a === `${b}:latest` || a.startsWith(`${b}:`) || a.startsWith(`${b}-`) || b.startsWith(a)
}

export function modelServesCapability(model: ModelRecord, capability: ModelCapability): boolean {
  return model.capabilities.includes(capability)
}

export function pickLocalModel(
  models: ModelRecord[],
  capability: ModelCapability,
  preference?: string,
): ModelRecord | null {
  const localPresent = models.filter(
    (m) => m.presence === "present" && m.source === "probed" && isLocalNode(m.nodeId) && m.runtime && m.baseUrl,
  )
  const capable = localPresent.filter((m) => modelServesCapability(m, capability))
  if (preference) {
    const preferred = capable.find((m) => modelMatchesPreference(m.name, preference))
    if (preferred) return preferred
    // A hard preference that is present locally but wrong capability still
    // should not silently switch models when the caller named one.
    const presentPreferred = localPresent.find((m) => modelMatchesPreference(m.name, preference))
    if (presentPreferred && modelServesCapability(presentPreferred, capability)) return presentPreferred
  }
  // A text or code turn should not pick a vision/multimodal (or embedding/image/STT)
  // model when a text-primary model is present. Vision models still serve text if
  // they are the only local option, or when the caller names them.
  if (capability === "text" || capability === "code") {
    const textPrimary = capable.filter(
      (m) =>
        !m.capabilities.includes("vision") &&
        !m.capabilities.includes("multimodal") &&
        !m.capabilities.includes("embedding") &&
        !m.capabilities.includes("image-generation") &&
        !m.capabilities.includes("speech-to-text"),
    )
    if (textPrimary.length) return textPrimary[0]
  }
  return capable[0] ?? null
}

function classificationOf(req: RouteRequest): string {
  if (req.routeClass === "private" || (req.contextTags ?? []).some((t) => t.trim().toLowerCase() === "private")) return "private"
  return req.privacy
}

function localityOf(decision: RouteDecision): "local" | "remote" | null {
  const target = decision.chosenTarget
  if (!target) return null
  if (target.providerId === "ollama-local" || target.providerId === "hermes-local") return "local"
  if (target.runtime === "ollama" || target.runtime === "lmstudio" || target.runtime === "llamacpp" || target.runtime === "vllm") return "local"
  return "remote"
}

function providerOf(decision: RouteDecision): string | null {
  const target = decision.chosenTarget
  if (!target) return null
  if (target.providerId) return target.providerId
  if (target.runtime === "ollama") return "ollama-local"
  if (target.runtime === "runpod") return "runpod"
  return target.runtime
}

/** Non-allow verdicts drop the target. A failed hook is deny, never allow. frozen denies every candidate, including local. */
export async function applyPolicy(decision: RouteDecision, req: RouteRequest): Promise<RouteDecision> {
  const policy = await consultPolicy({
    callerId: req.callerId ?? "compute-fabric",
    action: "route",
    providerId: providerOf(decision),
    model: decision.chosenTarget?.model ?? req.modelPreference ?? null,
    classification: classificationOf(req),
    locality: localityOf(decision),
  })
  if (policy.verdict === "allow") return decision
  const failClosed = policy.reason.startsWith("policy hook ")
  const reason = failClosed
    ? policy.reason
    : policy.verdict === "frozen"
      ? `frozen: ${policy.reason}`
      : policy.verdict === "needs-approval"
        ? `needs-approval: ${policy.reason}`
        : policy.reason || "policy_denied"
  return { ...decision, chosenTarget: null, outcome: "policy_denied", allowedRemote: false, reason }
}

function canonicalProviderId(id: string): string {
  const n = id.trim().toLowerCase()
  if (n === "ollama" || n === "local") return "ollama-local"
  if (n === "hermes") return "hermes-local"
  if (n === "openai") return "openai-api"
  if (n === "sigpod" || n === "runpod-primary") return "runpod"
  if (n === "openai-compat") return "openai-compatible"
  return n
}

function runtimeFor(id: string, legacy: string): RouteRuntime {
  if (id === "openai-api") return "openai"
  if (id === "hermes-local") return "openai-compatible"
  if (id === "ollama-local") return "ollama"
  if (legacy === "groq" || legacy === "anthropic" || legacy === "xai" || legacy === "venice" || legacy === "openrouter" || legacy === "openai-compatible" || legacy === "runpod" || legacy === "openai") {
    return legacy
  }
  return "openai-compatible"
}

function pinnedDecision(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now: number,
  localNodeId: string,
  env: Record<string, string | undefined>,
): RouteDecision {
  const capability: ModelCapability = req.capability ?? "text"
  const requestId = req.requestId?.trim() || randomUUID()
  const id = canonicalProviderId(req.providerId || "")
  const base = {
    at: now,
    requestId,
    capability,
    privacy: req.privacy,
    modelPreference: req.modelPreference,
    allowedRemote: req.privacy === "remote-ok",
  }
  if (id === "hermes-local") {
    if (req.hermesProbe?.ok && req.hermesProbe.baseUrl) {
      return {
        ...base,
        chosenTarget: {
          nodeId: "adapter:hermes-local",
          runtime: "openai-compatible",
          baseUrl: req.hermesProbe.baseUrl,
          model: req.modelPreference?.trim() || null,
          adapterId: "hermes",
          providerId: "hermes-local",
        },
        outcome: "routed_local",
        reason: "pinned provider hermes-local after a live probe",
      }
    }
    return { ...base, chosenTarget: null, outcome: "not_configured", reason: "not_configured: hermes-local exists, not enabled" }
  }
  if (id === "ollama-local") {
    const local = pickLocalModel(models, capability, req.modelPreference)
    if (local?.runtime && local.baseUrl && local.nodeId) {
      return {
        ...base,
        chosenTarget: { nodeId: local.nodeId, runtime: local.runtime, baseUrl: local.baseUrl, model: local.name, adapterId: "ollama", providerId: "ollama-local" },
        outcome: "routed_local",
        reason: `local-first: present model ${local.name} on ${local.nodeId}`,
      }
    }
    return {
      ...base,
      chosenTarget: null,
      outcome: "policy_denied",
      reason: `policy_denied: local-only request, no local present model serves ${capability}`,
    }
  }
  if (id === "runpod") {
    if (!runpod.configured || !runpod.baseUrl) {
      return { ...base, chosenTarget: null, outcome: "not_configured", reason: "not_configured: runpod adapter has no key or base URL in env" }
    }
    return {
      ...base,
      allowedRemote: true,
      chosenTarget: {
        nodeId: "runpod-primary",
        runtime: "runpod",
        baseUrl: runpod.baseUrl,
        model: req.modelPreference?.trim() || null,
        adapterId: "runpod",
        providerId: "runpod",
      },
      outcome: "routed_remote",
      reason: "pinned provider runpod",
    }
  }
  const resolved = resolveProvider(id, env)
  if (!resolved || resolved.status !== "available" || !resolved.baseUrl) {
    return {
      ...base,
      chosenTarget: null,
      outcome: resolved?.status === "unreachable" ? "runtime_unreachable" : "not_configured",
      reason: `not_configured: ${resolved?.legacyId ?? id} adapter has no key or base URL in env`,
    }
  }
  const legacy = resolved.legacyId
  return {
    ...base,
    allowedRemote: resolved.locality === "remote",
    chosenTarget: {
      nodeId: `adapter:${legacy}`,
      runtime: runtimeFor(resolved.id, legacy),
      baseUrl: resolved.baseUrl,
      model: req.modelPreference?.trim() || null,
      adapterId: legacy,
      providerId: resolved.id,
    },
    outcome: resolved.locality === "local" ? "routed_local" : "routed_remote",
    reason: `pinned provider ${resolved.id}`,
  }
}

function localFirstDecision(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now: number,
  localNodeId: string,
): RouteDecision {
  const capability: ModelCapability = req.capability ?? "text"
  const privacy = req.privacy
  const requestId = req.requestId?.trim() || randomUUID()
  const local = pickLocalModel(models, capability, req.modelPreference)

  const base = {
    at: now,
    requestId,
    capability,
    privacy,
    modelPreference: req.modelPreference,
    allowedRemote: privacy === "remote-ok",
  }

  if (local && local.runtime && local.baseUrl && local.nodeId) {
    const target: RouteTarget = {
      nodeId: local.nodeId,
      runtime: local.runtime,
      baseUrl: local.baseUrl,
      model: local.name,
    }
    const reason = req.modelPreference
      ? `local-first: present model ${local.name} on ${local.nodeId} matches preference ${req.modelPreference}`
      : `local-first: present model ${local.name} on ${local.nodeId} serves ${capability}`
    return { ...base, chosenTarget: target, reason, outcome: "routed_local" }
  }

  if (privacy === "local-only") {
    return {
      ...base,
      chosenTarget: null,
      reason: req.modelPreference
        ? `policy_denied: local-only request, no local present model matches ${req.modelPreference} for ${capability}`
        : `policy_denied: local-only request, no local present model serves ${capability}`,
      outcome: "policy_denied",
    }
  }

  // privacy === "remote-ok" and no local model
  if (!runpod.configured || !runpod.baseUrl) {
    return {
      ...base,
      chosenTarget: null,
      reason: "not_configured: remote allowed but no RunPod endpoint is configured (set RUNPOD_ENDPOINT or RUNPOD_ENDPOINT_URL)",
      outcome: "not_configured",
    }
  }

  const remoteModel = req.modelPreference?.trim() || null
  const target: RouteTarget = {
    nodeId: "runpod-primary",
    runtime: "runpod",
    baseUrl: runpod.baseUrl,
    model: remoteModel,
  }
  return {
    ...base,
    chosenTarget: target,
    reason: remoteModel
      ? `remote-ok: no local model available; attaching configured RunPod endpoint for ${remoteModel}`
      : "remote-ok: no local model available; attaching configured RunPod endpoint",
    outcome: "routed_remote",
  }
}

export async function decideRoute(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now = Date.now(),
  localNodeId = LOCAL_NODE_ID,
  env?: Record<string, string | undefined>,
): Promise<RouteDecision> {
  const built = req.providerId
    ? pinnedDecision(req, models, runpod, now, localNodeId, env ?? process.env)
    : localFirstDecision(req, models, runpod, now, localNodeId)
  return applyPolicy(built, req)
}

export async function routeAndLog(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now = Date.now(),
  env?: Record<string, string | undefined>,
): Promise<RouteDecision> {
  return recordRoute(await decideRoute(req, models, runpod, now, LOCAL_NODE_ID, env), env)
}
