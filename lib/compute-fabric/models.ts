/**
 * Model registry.
 *
 * Models actually returned by a reachable runtime are marked "present".
 * Historical adapter profiles from the recovered fabric design are listed
 * as "not_installed" until a probe observes them.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { FabricNode, ModelCapability, ModelRecord, RuntimeKind } from "./types"
import { listNodes, LOCAL_NODE_ID } from "./nodes"
import type { ProbeHooks } from "./probe"
import { loadRegistry, tagsMatch, type RegistryFile } from "@/lib/models/registry"

export interface DeclaredModelProfile {
  id: string
  name: string
  capabilities: ModelCapability[]
  notes: string
  /** Conservative tokens used to match a probed tag to this profile. */
  matchTokens: string[]
}

/**
 * Initial adapter profiles from the recovered design. These are not assumed
 * to be installed. Do not treat the names as a frozen architecture.
 */
export const DECLARED_MODEL_ROSTER: DeclaredModelProfile[] = [
  {
    id: "mistral-7b",
    name: "Mistral-7B",
    capabilities: ["text"],
    notes: "Historical QUICK / small-local text profile.",
    matchTokens: ["mistral-7b", "mistral:7b", "mistral7b"],
  },
  {
    id: "mixtral",
    name: "Mixtral",
    capabilities: ["text", "reasoning"],
    notes: "Historical DEEP / larger text profile (local or attachable GPU).",
    matchTokens: ["mixtral"],
  },
  {
    id: "moondream2",
    name: "moondream2",
    capabilities: ["vision", "text"],
    notes: "Small CPU-capable vision model (official GGUF + mmproj, installed locally when present).",
    matchTokens: ["moondream2", "moondream"],
  },
  {
    id: "llava",
    name: "LLaVA",
    capabilities: ["vision", "text"],
    notes: "Historical VISION profile.",
    matchTokens: ["llava"],
  },
  {
    id: "minicpm-v-4.5",
    name: "MiniCPM-V 4.5",
    capabilities: ["vision", "multimodal"],
    notes: "Historical VISION / OCR / visual-grounding profile.",
    matchTokens: ["minicpm-v"],
  },
  {
    id: "minicpm-o-2.6",
    name: "MiniCPM-o 2.6",
    capabilities: ["multimodal", "audio-input"],
    notes: "Historical multimodal voice/audio/vision profile.",
    matchTokens: ["minicpm-o"],
  },
  {
    id: "whisper-cpp",
    name: "Whisper.cpp",
    capabilities: ["speech-to-text"],
    notes: "Historical local speech-to-text profile.",
    matchTokens: ["whisper"],
  },
  {
    id: "stable-diffusion-webui",
    name: "Stable Diffusion WebUI",
    capabilities: ["image-generation"],
    notes: "Historical visual-generation profile.",
    matchTokens: ["stable-diffusion", "sdxl", "automatic1111"],
  },
  {
    id: "phi-2",
    name: "Phi-2",
    capabilities: ["code", "text"],
    notes: "Historical CODE / lightweight offline assistant profile.",
    matchTokens: ["phi-2", "phi2", "phi:2"],
  },
]

export function normalizeModelKey(name: string): string {
  return name.trim().toLowerCase().replace(/[:_]/g, "-")
}

export function inferCapabilities(name: string): ModelCapability[] {
  const n = normalizeModelKey(name)
  const caps = new Set<ModelCapability>()
  if (/embed|nomic-embed|bge-|e5-|minilm/.test(n)) caps.add("embedding")
  if (/whisper/.test(n)) caps.add("speech-to-text")
  if (/llava|vision|minicpm-v|moondream|bakllava/.test(n)) caps.add("vision")
  if (/minicpm-o/.test(n)) {
    caps.add("multimodal")
    caps.add("audio-input")
  }
  if (/stable-diffusion|sdxl|flux|automatic1111/.test(n)) caps.add("image-generation")
  if (/phi|coder|codellama|deepseek-coder|qwen2\.5-coder|qwen2-5-coder/.test(n)) caps.add("code")
  if (/mixtral/.test(n)) caps.add("reasoning")
  if (!caps.has("embedding") && !caps.has("image-generation") && !caps.has("speech-to-text")) {
    caps.add("text")
  }
  return Array.from(caps)
}

export function matchesDeclared(probedName: string, profile: DeclaredModelProfile): boolean {
  const key = normalizeModelKey(probedName)
  return profile.matchTokens.some((tok) => key.includes(normalizeModelKey(tok)))
}

function presentRecord(
  name: string,
  runtime: RuntimeKind,
  nodeId: string,
  baseUrl: string,
): ModelRecord {
  return {
    id: `present:${nodeId}:${runtime}:${name}`,
    name,
    capabilities: inferCapabilities(name),
    presence: "present",
    available: true,
    runtime,
    nodeId,
    baseUrl,
    source: "probed",
  }
}

export function modelsFromNodes(nodes: FabricNode[]): ModelRecord[] {
  const present: ModelRecord[] = []
  for (const node of nodes) {
    for (const rt of node.capability?.runtimes ?? []) {
      if (!rt.reachable) continue
      for (const name of rt.models) {
        present.push(presentRecord(name, rt.runtime, node.id, rt.baseUrl))
      }
    }
  }

  const declared: ModelRecord[] = []
  for (const profile of DECLARED_MODEL_ROSTER) {
    const hit = present.find((m) => matchesDeclared(m.name, profile))
    if (hit) continue
    declared.push({
      id: `declared:${profile.id}`,
      name: profile.name,
      capabilities: profile.capabilities,
      presence: "not_installed",
      available: false,
      runtime: null,
      nodeId: null,
      baseUrl: null,
      source: "declared_roster",
      notes: profile.notes,
    })
  }

  return [...present, ...declared]
}

function capsForTag(tag: string, role?: string): ModelCapability[] {
  if (role === "embedding") return ["embedding"]
  if (role === "image") return ["image-generation"]
  if (role === "stt") return ["speech-to-text"]
  const caps = new Set<ModelCapability>(inferCapabilities(tag))
  if (role === "coder") caps.add("code")
  if (role === "vision") caps.add("vision")
  return [...caps]
}

/**
 * Present models are the live probe tags, one each. Catalog rows that the
 * probe did not list stay not_installed. An unreachable probe reports none installed.
 */
export function modelsFedByRegistry(
  registry: Pick<RegistryFile, "models">,
  probe: { reachable: boolean; tags: string[] },
  endpoint: { nodeId: string; baseUrl: string } = { nodeId: LOCAL_NODE_ID, baseUrl: "http://127.0.0.1:11434" },
): ModelRecord[] {
  const present: ModelRecord[] = []
  const seen: string[] = []
  if (probe.reachable) {
    for (const tag of probe.tags) {
      if (!tag.trim() || seen.some((s) => tagsMatch(s, tag))) continue
      seen.push(tag)
      const entry = registry.models.find((m) => m.ollamaTag && tagsMatch(m.ollamaTag, tag))
      present.push({
        id: `present:${endpoint.nodeId}:ollama:${tag}`,
        name: tag,
        capabilities: capsForTag(tag, entry?.role),
        presence: "present",
        available: true,
        runtime: "ollama",
        nodeId: endpoint.nodeId,
        baseUrl: endpoint.baseUrl,
        source: "probed",
      })
    }
  }
  const missing: ModelRecord[] = []
  for (const entry of registry.models) {
    const tag = entry.ollamaTag
    if (!tag) {
      missing.push({
        id: `registry:${entry.id}`,
        name: entry.name,
        capabilities: capsForTag(entry.name, entry.role),
        presence: "not_installed",
        available: false,
        runtime: null,
        nodeId: null,
        baseUrl: null,
        source: "declared_roster",
        notes: "registry catalog row with no Ollama tag; not reported installed",
      })
      continue
    }
    if (seen.some((s) => tagsMatch(s, tag))) continue
    missing.push({
      id: `registry:${entry.id}`,
      name: tag,
      capabilities: capsForTag(tag, entry.role),
      presence: "not_installed",
      available: false,
      runtime: null,
      nodeId: null,
      baseUrl: null,
      source: "declared_roster",
      notes: probe.reachable
        ? "registry catalog row; absent from the live Ollama /api/tags probe"
        : "probe unreachable; not reported installed",
    })
  }
  return [...present, ...missing]
}

function mergeModelLists(probed: ModelRecord[], fed: ModelRecord[]): ModelRecord[] {
  const present: ModelRecord[] = []
  const seen: string[] = []
  for (const model of [...probed, ...fed]) {
    if (model.presence !== "present") continue
    if (seen.some((s) => tagsMatch(s, model.name))) continue
    seen.push(model.name)
    present.push(model)
  }
  const missing: ModelRecord[] = []
  const ids = new Set<string>()
  for (const model of [...probed, ...fed]) {
    if (model.presence === "present") continue
    if (seen.some((s) => tagsMatch(s, model.name))) continue
    if (ids.has(model.id)) continue
    ids.add(model.id)
    missing.push(model)
  }
  return [...present, ...missing]
}

/** Probe tags decide what is present. The model registry supplies the rest as not installed. */
export function modelListFromNodes(nodes: FabricNode[], env?: Record<string, string | undefined>): ModelRecord[] {
  const probed = modelsFromNodes(nodes)
  let registry: RegistryFile | null = null
  try {
    registry = loadRegistry(env)
  } catch {
    return probed
  }
  const ollama = nodes
    .flatMap((node) => (node.capability?.runtimes ?? []).map((rt) => ({ nodeId: node.id, rt })))
    .find((row) => row.rt.runtime === "ollama" && row.rt.reachable)
  const fed = modelsFedByRegistry(
    registry,
    { reachable: Boolean(ollama), tags: ollama?.rt.models ?? [] },
    { nodeId: ollama?.nodeId ?? LOCAL_NODE_ID, baseUrl: ollama?.rt.baseUrl ?? "http://127.0.0.1:11434" },
  )
  return mergeModelLists(probed, fed)
}

export async function listModels(hooks?: ProbeHooks): Promise<ModelRecord[]> {
  const nodes = await listNodes(hooks)
  return modelListFromNodes(nodes, hooks?.env)
}

export function presentModels(models: ModelRecord[]): ModelRecord[] {
  return models.filter((m) => m.presence === "present")
}

export function notInstalledModels(models: ModelRecord[]): ModelRecord[] {
  return models.filter((m) => m.presence === "not_installed")
}
