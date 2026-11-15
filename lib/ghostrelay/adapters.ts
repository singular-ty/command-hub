/**
 * Capability-based provider adapters. Local Ollama is probed live.
 * Remote providers are "not_configured" until their env is set; keys are
 * never returned. Routing still goes through the local-first policy.
 */
import { randomUUID } from "node:crypto"
import { inferCapabilities, modelsFromNodes, presentModels } from "@/lib/compute-fabric/models"
import { listNodes } from "@/lib/compute-fabric/nodes"
import { probeRuntime, type ProbeHooks } from "@/lib/compute-fabric/probe"
import { routeAndLog } from "@/lib/compute-fabric/policy"
import { runPodStatus } from "@/lib/compute-fabric/runpod"
import { DEFAULT_OLLAMA } from "@/lib/compute-fabric/probe"
import { recordRoute } from "@/lib/compute-fabric/route-log"
import type { ModelCapability, ModelRecord, RouteDecision, RouteTarget } from "@/lib/compute-fabric/types"
import { findAdapter, isDeepModel, isPrivateLocked, planRouteClass, resolvedPrivacy } from "./classes"
import type { GhostRelayRouteRequest } from "./types"
import type { AdapterKind, AdapterStatus, GhostRelaySnapshot, ProviderAdapter } from "./types"
import { publishRouteEvent } from "@/lib/signalframe/compute-events"
import { HOLD } from "./types"

const TEXT: ModelCapability[] = ["text"]
const TEXT_CODE: ModelCapability[] = ["text", "code"]

function envOf(hooks?: ProbeHooks) {
  return hooks?.env ?? process.env
}

function present(env: Record<string, string | undefined>, name: string): boolean {
  const v = env[name]?.trim()
  return Boolean(v && !v.includes("placeholder"))
}

function remoteAdapter(opts: {
  id: string
  label: string
  kind: AdapterKind
  capabilities: ModelCapability[]
  env: Record<string, string | undefined>
  keyEnv?: string
  urlEnv?: string
  urlEnvs?: string[]
  noteConfigured: string
}): ProviderAdapter {
  const urlEnvs = opts.urlEnvs ?? (opts.urlEnv ? [opts.urlEnv] : [])
  const envNames = [...urlEnvs, ...(opts.keyEnv ? [opts.keyEnv] : [])]
  let baseUrl: string | null = null
  let urlEnvUsed: string | null = null
  for (const name of urlEnvs) {
    const v = opts.env[name]?.trim()
    if (v) {
      baseUrl = v.replace(/\/+$/, "")
      urlEnvUsed = name
      break
    }
  }
  const apiKeyPresent = opts.keyEnv ? present(opts.env, opts.keyEnv) : true
  const configured = Boolean(baseUrl) || apiKeyPresent && Boolean(opts.keyEnv)
  // A key-only cloud provider is "configured" (not probed). A missing key+url is not_configured.
  const hasAny = Boolean(baseUrl) || (opts.keyEnv ? present(opts.env, opts.keyEnv) : false)
  const status: AdapterStatus = hasAny ? "configured" : "not_configured"
  return {
    id: opts.id,
    label: opts.label,
    kind: opts.kind,
    capabilities: opts.capabilities,
    status,
    configured: hasAny,
    baseUrl,
    envNames,
    apiKeyPresent,
    models: [],
    note: hasAny
      ? opts.noteConfigured + (urlEnvUsed ? ` (${urlEnvUsed})` : "")
      : "not_configured — set the listed env vars to attach this provider. Remote use still requires privacy=remote-ok.",
  }
}

export async function listAdapters(hooks?: ProbeHooks): Promise<ProviderAdapter[]> {
  const env = envOf(hooks)
  const ollamaBase = (env.OLLAMA_BASE_URL?.trim() || env.LOCAL_LLM_BASE_URL?.trim() || DEFAULT_OLLAMA).replace(/\/+$/, "")
  const ollama = await probeRuntime("ollama", ollamaBase, "OLLAMA_BASE_URL", hooks)
  const ollamaAdapter: ProviderAdapter = {
    id: "ollama",
    label: "Local Ollama",
    kind: "ollama",
    capabilities: ["text", "embedding"],
    status: ollama.reachable ? "probed" : "unreachable",
    configured: true,
    baseUrl: ollamaBase,
    envNames: ["OLLAMA_BASE_URL", "LOCAL_LLM_BASE_URL"],
    apiKeyPresent: false,
    models: ollama.models,
    note: ollama.reachable
      ? `probed at ${ollamaBase}`
      : `local Ollama not reachable at ${ollamaBase}: ${ollama.error}`,
  }

  const runpod = runPodStatus(hooks)
  const runpodAdapter: ProviderAdapter = {
    id: "runpod",
    label: "RunPod (single-account endpoint)",
    kind: "runpod",
    capabilities: TEXT,
    status: runpod.configured ? "configured" : "not_configured",
    configured: runpod.configured,
    baseUrl: runpod.baseUrl,
    envNames: ["RUNPOD_ENDPOINT", "RUNPOD_ENDPOINT_URL", "RUNPOD_BASE_URL", "RUNPOD_API_KEY"],
    apiKeyPresent: runpod.apiKeyPresent,
    models: [],
    note: runpod.note,
  }

  const remotes: ProviderAdapter[] = [
    remoteAdapter({
      id: "openai-compatible",
      label: "OpenAI-compatible endpoint",
      kind: "openai-compatible",
      capabilities: TEXT,
      env,
      urlEnv: "COMPUTE_OPENAI_BASE_URL",
      keyEnv: "COMPUTE_OPENAI_API_KEY",
      noteConfigured: "configured — extra OpenAI-compatible base URL",
    }),
    remoteAdapter({
      id: "openai",
      label: "OpenAI",
      kind: "openai",
      capabilities: TEXT,
      env,
      keyEnv: "OPENAI_API_KEY",
      urlEnv: "OPENAI_BASE_URL",
      noteConfigured: "configured — key or base URL present; not probed",
    }),
    remoteAdapter({
      id: "xai",
      label: "xAI",
      kind: "xai",
      capabilities: TEXT,
      env,
      keyEnv: "XAI_API_KEY",
      noteConfigured: "configured — key present; not probed",
    }),
    remoteAdapter({
      id: "groq",
      label: "Groq",
      kind: "groq",
      capabilities: TEXT,
      env,
      keyEnv: "GROQ_API_KEY",
      noteConfigured: "configured — key present; not probed",
    }),
    remoteAdapter({
      id: "anthropic",
      label: "Anthropic",
      kind: "anthropic",
      capabilities: TEXT,
      env,
      keyEnv: "ANTHROPIC_API_KEY",
      urlEnv: "ANTHROPIC_BASE_URL",
      noteConfigured: "configured — key present; not probed (paid API, no live probe)",
    }),
    remoteAdapter({
      id: "openrouter",
      label: "OpenRouter",
      kind: "openrouter",
      capabilities: TEXT,
      env,
      keyEnv: "OPENROUTER_API_KEY",
      urlEnv: "OPENROUTER_BASE_URL",
      noteConfigured: "configured — key present; not probed (paid API, no live probe)",
    }),
    remoteAdapter({
      id: "venice",
      label: "Venice",
      kind: "venice",
      capabilities: TEXT,
      env,
      keyEnv: "VENICE_API_KEY",
      noteConfigured: "configured — key present; not probed",
    }),
  ]

  return [ollamaAdapter, runpodAdapter, ...remotes]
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

function remoteTarget(kind: "groq" | "runpod", adapters: ProviderAdapter[], model: string | null): RouteTarget | null {
  if (kind === "runpod") {
    const a = findAdapter(adapters, "runpod")
    if (!a?.configured || !a.baseUrl) return null
    return { nodeId: "runpod-primary", runtime: "runpod", baseUrl: a.baseUrl, model, adapterId: "runpod" }
  }
  const a = findAdapter(adapters, "groq")
  if (!a?.configured) return null
  const baseUrl = a.baseUrl || "https://api.groq.com/openai/v1"
  return { nodeId: "adapter:groq", runtime: "groq", baseUrl, model, adapterId: "groq" }
}

export async function ghostRelayRoute(
  req: GhostRelayRouteRequest,
  hooks?: ProbeHooks,
): Promise<{ decision: RouteDecision; adapters: ProviderAdapter[] }> {
  const adapters = await listAdapters(hooks)
  const nodes = await listNodes(hooks)
  const models: ModelRecord[] = mergeOllamaModels(modelsFromNodes(nodes), adapters)
  const now = hooks?.now ? hooks.now() : Date.now()
  const runpod = runPodStatus(hooks)
  const locked = isPrivateLocked(req)
  const privacy = resolvedPrivacy(req)

  let decision: RouteDecision

  if (!req.routeClass) {
    decision = routeAndLog({ ...req, privacy }, models, runpod, now, hooks?.env)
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
      decision = routeAndLog(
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
      decision = routeAndLog(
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
      decision = routeAndLog(
        { privacy: "local-only", capability: plan.capability, modelPreference: plan.modelPreference, requestId: req.requestId },
        models,
        runpod,
        now,
        hooks?.env,
      )
    } else {
      const fallback = plan.remoteFallback
      const target = fallback === "none" ? null : remoteTarget(fallback, adapters, req.modelPreference ?? null)
      if (target) {
        decision = recordRoute(
          {
            at: now,
            requestId: req.requestId?.trim() || randomUUID(),
            capability: plan.capability,
            privacy: plan.privacy,
            modelPreference: req.modelPreference,
            allowedRemote: true,
            chosenTarget: target,
            reason:
              fallback === "groq"
                ? "fast: no small local model present; attaching configured Groq adapter (privacy=remote-ok)"
                : `${plan.routeClass}: no suitable local target; attaching configured RunPod endpoint (privacy=remote-ok)`,
            outcome: "routed_remote",
          },
          hooks?.env,
        )
      } else if (plan.privacy === "remote-ok" && !locked) {
        decision = recordRoute(
          {
            at: now,
            requestId: req.requestId?.trim() || randomUUID(),
            capability: plan.capability,
            privacy: plan.privacy,
            modelPreference: req.modelPreference,
            allowedRemote: true,
            chosenTarget: null,
            reason:
              fallback === "groq"
                ? "not_configured: FAST remote fallback is Groq, but GROQ_API_KEY is unset"
                : `not_configured: ${plan.routeClass} remote fallback is RunPod, but no endpoint is configured`,
            outcome: "not_configured",
          },
          hooks?.env,
        )
      } else {
        decision = recordRoute(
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
          hooks?.env,
        )
      }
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
