/**
 * Capability-based provider adapters. Local Ollama is probed live.
 * Remote providers are "not_configured" until their env is set; keys are
 * never returned. Routing still goes through the local-first policy.
 */
import { modelsFromNodes, presentModels } from "@/lib/compute-fabric/models"
import { listNodes } from "@/lib/compute-fabric/nodes"
import { probeRuntime, type ProbeHooks } from "@/lib/compute-fabric/probe"
import { decideRoute, routeAndLog, type RouteRequest } from "@/lib/compute-fabric/policy"
import { runPodStatus } from "@/lib/compute-fabric/runpod"
import { DEFAULT_OLLAMA } from "@/lib/compute-fabric/probe"
import type { ModelCapability, ModelRecord, RouteDecision } from "@/lib/compute-fabric/types"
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

export async function ghostRelayRoute(
  req: RouteRequest,
  hooks?: ProbeHooks,
): Promise<{ decision: RouteDecision; adapters: ProviderAdapter[] }> {
  const adapters = await listAdapters(hooks)
  const nodes = await listNodes(hooks)
  const models: ModelRecord[] = modelsFromNodes(nodes)
  // If local ollama is up, present models already come from the node probe.
  // If hooks only probed via listAdapters, merge ollama adapter tags into a synthetic present list when nodes missed them.
  const ollama = adapters.find((a) => a.id === "ollama")
  if (ollama?.status === "probed" && presentModels(models).length === 0 && ollama.models.length && ollama.baseUrl) {
    for (const name of ollama.models) {
      models.push({
        id: `present:hub-local:ollama:${name}`,
        name,
        capabilities: /embed/i.test(name) ? ["embedding"] : ["text"],
        presence: "present",
        available: true,
        runtime: "ollama",
        nodeId: "hub-local",
        baseUrl: ollama.baseUrl,
        source: "probed",
      })
    }
  }
  const decision = routeAndLog(req, models, runPodStatus(hooks), hooks?.now ? hooks.now() : Date.now(), hooks?.env)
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
    note: "Local Ollama is probed live. Remote providers stay not_configured until their env is set. Every call still goes through the local-first route policy; privacy defaults to local-only.",
    hold: HOLD,
    lattice_sync: false,
  }
}

export function adapterPublicView(adapter: ProviderAdapter): ProviderAdapter {
  return adapter
}
