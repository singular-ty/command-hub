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
import { LOCAL_NODE_ID } from "./nodes"
import { recordRoute } from "./route-log"
import type {
  ModelCapability,
  ModelRecord,
  PrivacyPolicy,
  RouteDecision,
  RouteTarget,
  RunPodAdapterStatus,
} from "./types"

export interface RouteRequest {
  capability?: ModelCapability
  privacy: PrivacyPolicy
  modelPreference?: string
  requestId?: string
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

export function decideRoute(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now = Date.now(),
  localNodeId = LOCAL_NODE_ID,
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

export function routeAndLog(
  req: RouteRequest,
  models: ModelRecord[],
  runpod: RunPodAdapterStatus,
  now = Date.now(),
  env?: Record<string, string | undefined>,
): RouteDecision {
  return recordRoute(decideRoute(req, models, runpod, now), env)
}
