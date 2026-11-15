/**
 * GhostRelay route classes from the EchoNexus role map.
 *
 * PRIVATE  → local only; PRIVATE-tagged context never leaves local
 * FAST     → small present local model, or a configured fast provider if remote-ok
 * DEEP     → larger present local model, else RunPod if remote-ok and configured
 * VISION   → present vision model (LLaVA / MiniCPM-V when installed), else RunPod if allowed
 * GPU HEAVY → RunPod if remote-ok and configured; local only when a GPU was actually probed
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { isLocalNode, modelServesCapability } from "@/lib/compute-fabric/policy"
import type { FabricNode, ModelCapability, ModelRecord, PrivacyPolicy } from "@/lib/compute-fabric/types"
import type { GhostRelayRouteRequest, ProviderAdapter, RouteClass } from "./types"

export function hasPrivateTag(tags?: string[]): boolean {
  return (tags ?? []).some((t) => t.trim().toLowerCase() === "private")
}

export function isPrivateLocked(req: GhostRelayRouteRequest): boolean {
  return req.routeClass === "private" || hasPrivateTag(req.contextTags)
}

export function resolvedPrivacy(req: GhostRelayRouteRequest): PrivacyPolicy {
  if (isPrivateLocked(req)) return "local-only"
  return req.privacy ?? "local-only"
}

/** Billions of parameters if the name encodes a size like 0.5b, 7b, 70B. */
export function parameterBillions(name: string): number | null {
  const n = name.trim().toLowerCase()
  // Do not treat MoE shapes like 8x7b as a 7B dense model.
  if (/\d+x\d+(?:\.\d+)?\s*b\b/.test(n)) return null
  const m = n.match(/(^|[^x\d])(\d+(?:\.\d+)?)\s*b\b/)
  if (m) return Number(m[2])
  return null
}

export function isSmallFastModel(model: ModelRecord): boolean {
  const n = model.name.trim().toLowerCase()
  if (/mixtral|\d+x\d+/.test(n)) return false
  const b = parameterBillions(model.name)
  if (b != null && b <= 8) return true
  if (b == null && /\b(phi-?2|phi-?3|tiny|mini|instant)\b/.test(n)) return true
  return false
}

export function isDeepModel(model: ModelRecord): boolean {
  const n = model.name.trim().toLowerCase()
  if (/mixtral|8x7|8x22/.test(n)) return true
  const b = parameterBillions(model.name)
  if (b != null && b >= 14) return true
  return false
}

function localPresent(models: ModelRecord[], capability: ModelCapability): ModelRecord[] {
  return models.filter(
    (m) =>
      m.presence === "present" &&
      m.source === "probed" &&
      isLocalNode(m.nodeId) &&
      m.runtime &&
      m.baseUrl &&
      modelServesCapability(m, capability),
  )
}

export function pickSmallLocal(models: ModelRecord[], capability: ModelCapability): ModelRecord | null {
  const pool = localPresent(models, capability).filter(isSmallFastModel)
  pool.sort((a, b) => (parameterBillions(a.name) ?? 99) - (parameterBillions(b.name) ?? 99))
  return pool[0] ?? null
}

export function pickDeepLocal(models: ModelRecord[], capability: ModelCapability): ModelRecord | null {
  const pool = localPresent(models, capability).filter(isDeepModel)
  pool.sort((a, b) => (parameterBillions(b.name) ?? 0) - (parameterBillions(a.name) ?? 0))
  return pool[0] ?? null
}

export function pickVisionLocal(models: ModelRecord[]): ModelRecord | null {
  const pool = localPresent(models, "vision")
  const preferred = pool.find((m) => /llava|minicpm-v/.test(m.name.toLowerCase()))
  return preferred ?? pool[0] ?? null
}

export function localGpuProbed(nodes: FabricNode[]): boolean {
  return nodes.some((n) => isLocalNode(n.id) && n.capability?.gpu.present === true)
}

export interface ClassPlan {
  routeClass: RouteClass | null
  privacy: PrivacyPolicy
  lockedPrivate: boolean
  capability: ModelCapability
  modelPreference?: string
  /** Remote fallback after local selection fails. Never used when lockedPrivate. */
  remoteFallback: "none" | "groq" | "runpod"
  reasonIfNoLocal: string
}

export function planRouteClass(
  req: GhostRelayRouteRequest,
  models: ModelRecord[],
  nodes: FabricNode[],
): ClassPlan {
  const lockedPrivate = isPrivateLocked(req)
  const privacy = resolvedPrivacy(req)
  const requested = req.capability ?? "text"
  const routeClass: RouteClass | null = lockedPrivate ? "private" : (req.routeClass ?? null)

  if (routeClass === "private" || routeClass === null) {
    return {
      routeClass,
      privacy,
      lockedPrivate,
      capability: requested,
      modelPreference: req.modelPreference,
      remoteFallback: "none",
      reasonIfNoLocal: lockedPrivate
        ? "policy_denied: PRIVATE-tagged context never leaves local, and no local present model can serve this request"
        : "no local present model; existing local-first policy applies",
    }
  }

  if (routeClass === "fast") {
    const small = pickSmallLocal(models, requested)
    return {
      routeClass,
      privacy,
      lockedPrivate,
      capability: requested,
      modelPreference: req.modelPreference ?? small?.name,
      remoteFallback: privacy === "remote-ok" && !lockedPrivate ? "groq" : "none",
      reasonIfNoLocal:
        "fast: no small local model is present" +
        (privacy === "remote-ok" ? "" : " (Groq requires privacy=remote-ok and GROQ_API_KEY)"),
    }
  }

  if (routeClass === "deep") {
    const deep = pickDeepLocal(models, requested)
    return {
      routeClass,
      privacy,
      lockedPrivate,
      capability: requested,
      modelPreference: req.modelPreference ?? deep?.name,
      remoteFallback: privacy === "remote-ok" && !lockedPrivate ? "runpod" : "none",
      reasonIfNoLocal:
        "deep: no larger local model is present (Mixtral / 14B+); RunPod requires privacy=remote-ok and a configured endpoint",
    }
  }

  if (routeClass === "vision") {
    const vision = pickVisionLocal(models)
    return {
      routeClass,
      privacy,
      lockedPrivate,
      capability: "vision",
      modelPreference: req.modelPreference ?? vision?.name,
      remoteFallback: privacy === "remote-ok" && !lockedPrivate ? "runpod" : "none",
      reasonIfNoLocal:
        "vision: no present local vision model (LLaVA / MiniCPM-V only if installed); RunPod requires privacy=remote-ok and a configured endpoint",
    }
  }

  // gpu-heavy
  const hasGpu = localGpuProbed(nodes)
  return {
    routeClass,
    privacy,
    lockedPrivate,
    capability: requested,
    modelPreference: req.modelPreference,
    remoteFallback: privacy === "remote-ok" && !lockedPrivate ? "runpod" : "none",
    reasonIfNoLocal: hasGpu
      ? "gpu-heavy: local GPU observed but no capable present model; RunPod requires privacy=remote-ok and a configured endpoint"
      : "gpu-heavy: no local GPU was probed; RunPod requires privacy=remote-ok and a configured endpoint",
  }
}

export function findAdapter(adapters: ProviderAdapter[], id: string): ProviderAdapter | undefined {
  return adapters.find((a) => a.id === id)
}
