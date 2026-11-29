/**
 * Capability-based provider adapters. Local Ollama is probed live.
 * Remote providers are "not_configured" until their env is set; keys are
 * never returned. Routing still goes through the local-first policy.
 */
import { inferCapabilities, modelsFromNodes, presentModels } from "@/lib/compute-fabric/models"
import { listNodes } from "@/lib/compute-fabric/nodes"
import { probeRuntime, type ProbeHooks } from "@/lib/compute-fabric/probe"
import { randomUUID } from "node:crypto"
import { applyPolicy, routeAndLog } from "@/lib/compute-fabric/policy"
import { listProviders, type FabricProvider } from "@/lib/compute-fabric/providers"
import { runPodStatus } from "@/lib/compute-fabric/runpod"
import { DEFAULT_OLLAMA } from "@/lib/compute-fabric/probe"
import { recordRoute } from "@/lib/compute-fabric/route-log"
import type { ModelCapability, ModelRecord, RouteDecision } from "@/lib/compute-fabric/types"
import { isDeepModel, isPrivateLocked, planRouteClass, resolvedPrivacy } from "./classes"
import type { GhostRelayRouteRequest } from "./types"
import type { GhostRelaySnapshot, ProviderAdapter } from "./types"
import { publishRouteEvent } from "@/lib/signalframe/compute-events"
import { HOLD } from "./types"

const TEXT: ModelCapability[] = ["text"]
const TEXT_CODE: ModelCapability[] = ["text", "code"]

function envOf(hooks?: ProbeHooks) {
  return hooks?.env ?? process.env
}

function adapterFromProvider(p: FabricProvider, ollamaModels: string[], runpodNote: string | null): ProviderAdapter {
  const kind = (p.legacyId === "hermes" ? "openai-compatible" : p.legacyId) as ProviderAdapter["kind"]
  if (p.id === "ollama-local") {
    return {
      id: "ollama",
      label: "Local Ollama",
      kind: "ollama",
      capabilities: ["text", "embedding"],
      status: p.status === "available" ? "probed" : "unreachable",
      configured: true,
      baseUrl: p.baseUrl,
      envNames: p.envNames,
      apiKeyPresent: false,
      models: ollamaModels,
      note: p.note,
    }
  }
  if (p.id === "runpod") {
    return {
      id: "runpod",
      label: "RunPod (single-account endpoint)",
      kind: "runpod",
      capabilities: TEXT,
      status: p.status === "available" ? "configured" : "not_configured",
      configured: p.status === "available",
      baseUrl: p.baseUrl,
      envNames: p.envNames,
      apiKeyPresent: p.keyPresent,
      models: [],
      note: runpodNote || p.note,
    }
  }
  if (p.id === "hermes-local") {
    return {
      id: "hermes-local",
      label: "Hermes api_server",
      kind,
      capabilities: TEXT_CODE,
      status: "not_configured",
      configured: false,
      baseUrl: null,
      envNames: p.envNames,
      apiKeyPresent: p.keyPresent,
      models: [],
      note: p.note,
    }
  }
  const configured = p.status === "available"
  return {
    id: p.legacyId,
    label: p.label,
    kind,
    capabilities: TEXT,
    status: configured ? "configured" : "not_configured",
    configured,
    baseUrl: p.baseUrl,
    envNames: p.envNames,
    apiKeyPresent: p.keyPresent,
    models: [],
    note: configured ? p.note : "not_configured — set the listed env vars to attach this provider. Remote use still requires privacy=remote-ok.",
  }
}

export async function listAdapters(hooks?: ProbeHooks): Promise<ProviderAdapter[]> {
  const env = envOf(hooks)
  const ollamaBase = (env.OLLAMA_BASE_URL?.trim() || env.LOCAL_LLM_BASE_URL?.trim() || DEFAULT_OLLAMA).replace(/\/+$/, "")
  const ollama = await probeRuntime("ollama", ollamaBase, "OLLAMA_BASE_URL", hooks)
  const runpod = runPodStatus(hooks)
  const providers = listProviders(env, { reachable: ollama.reachable, baseUrl: ollamaBase })
  return providers.map((p) => adapterFromProvider(p, ollama.models, p.id === "runpod" ? runpod.note : null))
}

function mergeOllamaModels(models: ModelRecord[], adapters: ProviderAdapter[]): ModelRecord[] {
  const ollama = adapters.find((a) => a.id === "ollama")
  if (ollama?.status === "probed" && presentModels(models).length === 0 && ollama.models.length && ollama.baseUrl) {
    for (const name of ollama.models) {
      models.push({
        id: `present:hub-local:ollama:${name}`,
        name,
        capabilities: inferCapabilities(name),
        presence: "present",
        available: true,
        runtime: "ollama",
        nodeId: "hub-local",
        baseUrl: ollama.baseUrl,
        source: "probed",
      })
    }
  }
  return models
}

export async function ghostRelayRoute(
  req: GhostRelayRouteRequest,
  hooks?: ProbeHooks,
): Promise<{ decision: RouteDecision; adapters: ProviderAdapter[] }> {
  req = { ...req, callerId: req.callerId || "ghostrelay" }
  const adapters = await listAdapters(hooks)
  const nodes = await listNodes(hooks)
  const models: ModelRecord[] = mergeOllamaModels(modelsFromNodes(nodes), adapters)
  const now = hooks?.now ? hooks.now() : Date.now()
  const runpod = runPodStatus(hooks)
  const locked = isPrivateLocked(req)
  const privacy = resolvedPrivacy(req)

  let decision: RouteDecision

  if (!req.routeClass) {
    decision = await routeAndLog({ ...req, privacy }, models, runpod, now, hooks?.env)
    if (locked && decision.outcome === "routed_remote") {
      decision = recordRoute(
        {
          ...decision,
          privacy: "local-only",
          allowedRemote: false,
          chosenTarget: null,
          outcome: "policy_denied",
          reason: "policy_denied: PRIVATE-tagged context never leaves local",
        },
        hooks?.env,
      )
    }
  } else {
    const plan = planRouteClass({ ...req, privacy }, models, nodes)
    const hasLocalPreference = Boolean(plan.modelPreference && models.some((m) => m.presence === "present" && m.name === plan.modelPreference))
    if (plan.routeClass === "private") {
      decision = await routeAndLog(
        { privacy: "local-only", capability: plan.capability, modelPreference: req.modelPreference, requestId: req.requestId },
        models,
        runpod,
        now,
        hooks?.env,
      )
      if (decision.outcome === "policy_denied") {
        decision = recordRoute(
          {
            ...decision,
            privacy: "local-only",
            allowedRemote: false,
            reason: "policy_denied: PRIVATE-tagged context never leaves local, and no local present model can serve this request",
          },
          hooks?.env,
        )
      }
      if (decision.outcome === "routed_remote") {
        decision = recordRoute(
          {
            ...decision,
            privacy: "local-only",
            allowedRemote: false,
            chosenTarget: null,
            outcome: "policy_denied",
            reason: "policy_denied: PRIVATE-tagged context never leaves local",
          },
          hooks?.env,
        )
      }
    } else if (hasLocalPreference && plan.routeClass !== "gpu-heavy") {
      decision = await routeAndLog(
        { privacy: plan.privacy, capability: plan.capability, modelPreference: plan.modelPreference, requestId: req.requestId },
        models,
        runpod,
        now,
        hooks?.env,
      )
      if (plan.routeClass === "deep" && decision.outcome === "routed_local" && decision.chosenTarget?.model) {
        const picked = models.find((m) => m.name === decision.chosenTarget?.model)
        if (picked && !isDeepModel(picked)) {
          decision = recordRoute(
            { ...decision, chosenTarget: null, outcome: "policy_denied", reason: plan.reasonIfNoLocal },
            hooks?.env,
          )
        }
      }
    } else if (plan.routeClass === "gpu-heavy" && nodes.some((n) => n.capability?.gpu.present) && plan.modelPreference) {
      decision = await routeAndLog(
        { privacy: "local-only", capability: plan.capability, modelPreference: plan.modelPreference, requestId: req.requestId },
        models,
        runpod,
        now,
        hooks?.env,
      )
    } else if (plan.remoteFallback !== "none" && plan.privacy === "remote-ok" && !locked) {
      decision = await routeAndLog(
        {
          callerId: "ghostrelay",
          privacy: plan.privacy,
          capability: plan.capability,
          modelPreference: req.modelPreference,
          requestId: req.requestId,
          providerId: plan.remoteFallback === "groq" ? "groq" : "runpod",
          routeClass: plan.routeClass ?? undefined,
          contextTags: req.contextTags,
        },
        models,
        runpod,
        now,
        hooks?.env,
      )
    } else {
      // The class planner already found no suitable local model. Do not let the
      // text local-first picker substitute a different model.
      decision = recordRoute(
        await applyPolicy(
          {
            at: now,
            requestId: req.requestId?.trim() || randomUUID(),
            capability: plan.capability,
            privacy: plan.privacy,
            modelPreference: req.modelPreference,
            allowedRemote: false,
            chosenTarget: null,
            reason: plan.reasonIfNoLocal,
            outcome: "policy_denied",
          },
          { ...req, callerId: "ghostrelay", privacy: plan.privacy, capability: plan.capability },
        ),
        hooks?.env,
      )
    }
    if (locked && decision.outcome === "routed_remote") {
      decision = recordRoute(
        {
          ...decision,
          privacy: "local-only",
          allowedRemote: false,
          chosenTarget: null,
          outcome: "policy_denied",
          reason: "policy_denied: PRIVATE-tagged context never leaves local",
        },
        hooks?.env,
      )
    }
  }

  publishRouteEvent(decision, hooks?.env)
  return { decision, adapters }
}

export async function ghostRelaySnapshot(hooks?: ProbeHooks, lastRoute: RouteDecision | null = null): Promise<GhostRelaySnapshot> {
  const adapters = await listAdapters(hooks)
  return {
    ok: true,
    service: "ghostrelay",
    generatedAt: hooks?.now ? hooks.now() : Date.now(),
    adapters,
    lastRoute,
    note: "Local Ollama is probed live. Remote providers (Groq, Anthropic, OpenRouter, OpenAI-compatible, and others) stay not_configured until their env is set. Route classes: PRIVATE stays local; FAST/DEEP/VISION/GPU HEAVY may use a configured remote only with privacy=remote-ok. PRIVATE-tagged context never leaves local.",
    hold: HOLD,
    lattice_sync: false,
  }
}

export function adapterPublicView(adapter: ProviderAdapter): ProviderAdapter {
  return adapter
}
