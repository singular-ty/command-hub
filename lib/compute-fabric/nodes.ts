/**
 * Node registry.
 *
 * The active registry is only what can be probed live or what the operator
 * configures: this Command Hub host, plus any later endpoint (RunPod, a
 * phone Termux Ollama, another workstation). Historical machines from the
 * recovery document are kept as RETIRED and are not treated as current nodes.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { probeCpu, probeGpu, probeHostname, probeOsPrettyName, probeRam, probeRuntime, probeRuntimes, type ProbeHooks } from "./probe"
import type { FabricNode, NodeCapability, NodeRole, RuntimeKind } from "./types"
import { ensureDir, fabricDataDir } from "./store"

export const LOCAL_NODE_ID = "hub-local"

/** Default heartbeat TTL. A node with a stale heartbeat is offline, not online. */
export const DEFAULT_HEARTBEAT_TTL_MS = 60_000

export function heartbeatTtlMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.COMPUTE_FABRIC_HEARTBEAT_TTL_MS?.trim()
  const n = raw ? Number(raw) : DEFAULT_HEARTBEAT_TTL_MS
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_HEARTBEAT_TTL_MS
}

export function applyHeartbeatExpiry(node: FabricNode, now = Date.now(), ttlMs = DEFAULT_HEARTBEAT_TTL_MS): FabricNode {
  if (node.reachability === "retired") return node
  const beat = node.lastHeartbeatAt ?? node.probedAt
  if (beat == null) {
    return { ...node, lastHeartbeatAt: null, heartbeatExpiresAt: null }
  }
  const expires = beat + ttlMs
  if (now <= expires) {
    return { ...node, lastHeartbeatAt: beat, heartbeatExpiresAt: expires }
  }
  return {
    ...node,
    lastHeartbeatAt: beat,
    heartbeatExpiresAt: expires,
    reachability: "offline",
    reachabilityNote: `offline — last heartbeat at ${beat}, TTL ${ttlMs} ms expired`,
  }
}

export function recordHeartbeat(
  node: FabricNode,
  at = Date.now(),
  ttlMs = DEFAULT_HEARTBEAT_TTL_MS,
): FabricNode {
  if (node.reachability === "retired") return node
  return {
    ...node,
    lastHeartbeatAt: at,
    probedAt: node.probedAt ?? at,
    heartbeatExpiresAt: at + ttlMs,
    reachability: node.capability ? "probed" : node.reachability === "configured_not_reachable" ? "configured_not_reachable" : "probed",
    reachabilityNote: node.capability ? `heartbeat at ${at}` : node.reachabilityNote,
  }
}


export const RETIRED_NOTE =
  "retired — historical, from the recovery document; this hardware is no longer in service"

export const CONFIGURED_NOT_REACHABLE = "configured, not reachable from here"

/** Operator-supplied endpoint that can be added without a code change. */
export interface NodeConfig {
  id: string
  label?: string
  role?: NodeRole
  runtime?: RuntimeKind
  baseUrl: string
  machine?: string
  notes?: string
}

/**
 * Historical devices from the recovered topology. Not current inventory.
 * The RTX 4070 workstation, Pi, Pixels, T7, and related rigs are gone.
 */
export const RETIRED_NODES: FabricNode[] = [
  {
    id: "EchoNexus_Prime_42",
    label: "EchoNexus_Prime_42",
    role: "primary_gpu",
    declaredHardware: {
      machine: "ASUS Z790",
      gpu: "NVIDIA RTX 4070",
      os: "EndeavourOS",
      notes: "Historical primary GPU workstation from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "P16",
    label: "ThinkPad P16 Gen 2",
    role: "mobile_dev",
    declaredHardware: {
      machine: "ThinkPad P16 Gen 2",
      cpu: "Intel Core i7-14700HX",
      notes: "Historical mobile dev workstation from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "Heimdallr_P14",
    label: "ThinkPad P14s Gen 5 AMD (HEIMDALLR)",
    role: "security_control",
    declaredHardware: {
      machine: "ThinkPad P14s Gen 5 AMD",
      notes: "Historical security/control node from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "Pixel10",
    label: "Pixel 10 Pro / Pro Max",
    role: "field",
    declaredHardware: {
      machine: "Pixel 10 Pro / Pro Max",
      os: "GrapheneOS",
      notes: "Historical field node from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "Pixel9",
    label: "Pixel 9 Pro",
    role: "field",
    declaredHardware: {
      machine: "Pixel 9 Pro",
      os: "GrapheneOS",
      notes: "Historical secondary field node from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "EchoCommPi",
    label: "EchoComm Pi",
    role: "relay",
    declaredHardware: {
      machine: "Raspberry Pi Zero",
      notes: "Historical Pi Zero relay from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
  {
    id: "T7",
    label: "EchoRoot / GhostRoot T7",
    role: "storage",
    declaredHardware: {
      machine: "Samsung T7 Shield 2 TB",
      notes: "Historical physical vault from the recovery document. Retired; no longer in service.",
    },
    reachability: "retired",
    reachabilityNote: RETIRED_NOTE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
]

export function retiredNodes(): FabricNode[] {
  return RETIRED_NODES.map((n) => ({ ...n, declaredHardware: { ...n.declaredHardware } }))
}

export function isActiveNode(node: FabricNode): boolean {
  return node.reachability !== "retired"
}

export function parseNodeConfig(raw: unknown): NodeConfig | null {
  if (!raw || typeof raw !== "object") return null
  const o = raw as Record<string, unknown>
  const id = typeof o.id === "string" ? o.id.trim() : ""
  const baseUrl = typeof o.baseUrl === "string" ? o.baseUrl.trim().replace(/\/+$/, "") : ""
  if (!id || !baseUrl) return null
  if (id === LOCAL_NODE_ID) return null
  const runtime: RuntimeKind =
    o.runtime === "ollama" || o.runtime === "lmstudio" || o.runtime === "llamacpp" || o.runtime === "vllm"
      ? o.runtime
      : guessRuntime(baseUrl)
  const role: NodeRole =
    o.role === "primary_gpu" ||
    o.role === "mobile_dev" ||
    o.role === "security_control" ||
    o.role === "field" ||
    o.role === "relay" ||
    o.role === "storage" ||
    o.role === "local_probe" ||
    o.role === "attachable_gpu"
      ? o.role
      : "attachable_gpu"
  return {
    id,
    baseUrl,
    runtime,
    role,
    label: typeof o.label === "string" && o.label.trim() ? o.label.trim() : id,
    machine: typeof o.machine === "string" ? o.machine : undefined,
    notes: typeof o.notes === "string" ? o.notes : undefined,
  }
}

export function parseNodeConfigList(raw: string): NodeConfig[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: NodeConfig[] = []
    const seen = new Set<string>()
    for (const item of parsed) {
      const cfg = parseNodeConfig(item)
      if (!cfg || seen.has(cfg.id)) continue
      seen.add(cfg.id)
      out.push(cfg)
    }
    return out
  } catch {
    return []
  }
}

/**
 * Load operator-added nodes from COMPUTE_FABRIC_NODES (JSON array) or
 * COMPUTE_FABRIC_NODES_FILE (path to the same JSON). Empty is valid.
 */
export function nodeConfigPath(env: Record<string, string | undefined> = process.env): string {
  const file = env.COMPUTE_FABRIC_NODES_FILE?.trim()
  if (file) return file
  return path.join(fabricDataDir(env), "nodes.json")
}

export function loadNodeConfigs(hooks?: ProbeHooks): NodeConfig[] {
  const env = hooks?.env ?? process.env
  const fromEnv = env.COMPUTE_FABRIC_NODES?.trim()
  if (fromEnv) return parseNodeConfigList(fromEnv)
  const file = nodeConfigPath(env)
  try {
    if (!existsSync(file)) return []
    return parseNodeConfigList(readFileSync(file, "utf8"))
  } catch {
    return []
  }
}

export function writeNodeConfigs(configs: NodeConfig[], env: Record<string, string | undefined> = process.env): string {
  const file = nodeConfigPath(env)
  ensureDir(path.dirname(file))
  writeFileSync(file, `${JSON.stringify(configs, null, 2)}\n`, "utf8")
  return file
}

/** Add or replace an operator-configured node in the on-disk registry (not the retired list). */
export function addNodeConfig(input: unknown, env: Record<string, string | undefined> = process.env): NodeConfig {
  const cfg = parseNodeConfig(input)
  if (!cfg) throw new Error("node config requires id and baseUrl")
  const existing = loadNodeConfigs({ env }).filter((n) => n.id !== cfg.id)
  const next = [...existing, cfg]
  writeNodeConfigs(next, env)
  return cfg
}

export async function buildConfiguredNode(config: NodeConfig, hooks?: ProbeHooks): Promise<FabricNode> {
  const now = hooks?.now ? hooks.now() : Date.now()
  const endpoint = await probeRuntime(
    config.runtime ?? "ollama",
    config.baseUrl,
    `configured:${config.id}`,
    hooks,
  )
  const reachable = endpoint.reachable
  return {
    id: config.id,
    label: config.label || config.id,
    role: config.role ?? "attachable_gpu",
    declaredHardware: {
      machine: config.machine || config.label || config.id,
      notes: config.notes || `Operator-configured ${config.runtime ?? "ollama"} endpoint at ${config.baseUrl}.`,
    },
    reachability: reachable ? "probed" : "configured_not_reachable",
    reachabilityNote: reachable ? `probed at ${config.baseUrl}` : CONFIGURED_NOT_REACHABLE,
    probedAt: now,
    lastHeartbeatAt: now,
    heartbeatExpiresAt: now + heartbeatTtlMs(hooks?.env ?? process.env),
    capability: {
      cpu: { source: "unavailable", modelName: null, architecture: null, logicalCpus: null, hypervisor: null },
      ram: { source: "unavailable", memTotalBytes: null, memAvailableBytes: null },
      gpu: { source: "unavailable", present: false, devices: [], error: "not probed on a remote endpoint" },
      osPrettyName: null,
      hostname: null,
      runtimes: [endpoint],
    },
    maturity: "BUILT",
  }
}

export async function probeLocalCapability(hooks?: ProbeHooks): Promise<NodeCapability> {
  const [gpu, runtimes] = await Promise.all([probeGpu(hooks), probeRuntimes(hooks)])
  return {
    cpu: probeCpu(hooks),
    ram: probeRam(hooks),
    gpu,
    osPrettyName: probeOsPrettyName(hooks),
    hostname: probeHostname(hooks),
    runtimes,
  }
}

export async function buildLocalNode(hooks?: ProbeHooks): Promise<FabricNode> {
  const now = hooks?.now ? hooks.now() : Date.now()
  const capability = await probeLocalCapability(hooks)
  const hostname = capability.hostname
  return {
    id: LOCAL_NODE_ID,
    label: hostname ? `Command Hub host (${hostname})` : "Command Hub host (this process)",
    role: "local_probe",
    declaredHardware: {
      machine: "this Command Hub process host",
      notes: "Measured on the machine running the hub.",
    },
    reachability: "probed",
    reachabilityNote: "probed on this host",
    probedAt: now,
    lastHeartbeatAt: now,
    heartbeatExpiresAt: now + heartbeatTtlMs(hooks?.env ?? process.env),
    capability,
    maturity: "TESTED",
  }
}

/**
 * Active registry: the probed local host plus any operator-configured
 * endpoints. Retired historical machines are not included.
 */
export async function listNodes(hooks?: ProbeHooks): Promise<FabricNode[]> {
  const env = hooks?.env ?? process.env
  const now = hooks?.now ? hooks.now() : Date.now()
  const ttl = heartbeatTtlMs(env)
  const local = await buildLocalNode(hooks)
  const configured = await Promise.all(loadNodeConfigs(hooks).map((cfg) => buildConfiguredNode(cfg, hooks)))
  return [local, ...configured].map((n) => applyHeartbeatExpiry(n, now, ttl))
}

export function getNode(nodes: FabricNode[], id: string): FabricNode | undefined {
  return nodes.find((n) => n.id === id)
}

function guessRuntime(url: string): RuntimeKind {
  const u = url.toLowerCase()
  if (u.includes("1234") || u.includes("lmstudio") || u.includes("lm-studio")) return "lmstudio"
  if (u.includes("vllm")) return "vllm"
  if (u.includes("llamacpp") || u.includes("llama.cpp")) return "llamacpp"
  return "ollama"
}
