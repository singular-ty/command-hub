/**
 * Node registry.
 *
 * Declared operator nodes are seeded from the recovered device topology and
 * stay "declared, not reachable from here" until a live probe succeeds.
 * The local Command Hub host is probed for real CPU, RAM, GPU, and runtimes.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { probeCpu, probeGpu, probeHostname, probeOsPrettyName, probeRam, probeRuntimes, type ProbeHooks } from "./probe"
import type { FabricNode, NodeCapability } from "./types"

export const LOCAL_NODE_ID = "hub-local"

export const DECLARED_NOT_REACHABLE = "declared, not reachable from here"

/** Seed list from the recovered device topology. Hardware is declared, not measured. */
export const DECLARED_NODES: FabricNode[] = [
  {
    id: "EchoNexus_Prime_42",
    label: "EchoNexus_Prime_42",
    role: "primary_gpu",
    declaredHardware: {
      machine: "ASUS Z790",
      gpu: "NVIDIA RTX 4070",
      os: "EndeavourOS",
      notes: "Primary local inference / CommandHub / NEX / Ollama / LM Studio node. CPU SKU is not assumed; discover at runtime.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Mobile dev workstation, secondary inference, CommandHub/SigPod client, RunPod control.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Security/control node for Heimdall services, recovery/admin, secondary local AI. Treat current availability separately from declared role.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Field node: Ghostlight.core, Termux, proot, CommandHub PWA, GrapheneBridge, whisper.cpp. Do not assume desktop-size models.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Secondary / Phoenix field node. Same field-node architecture as Pixel10.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Lightweight relay / presence beacon / future WhisperMesh endpoint. Do not assign LLM workloads beyond hardware capability.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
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
      notes: "Physical vault: models, datasets, MirrorNet, backups, job artifacts. Storage, not an implicitly trusted executable source. Verify hashes before loading models/binaries.",
    },
    reachability: "declared_not_reachable",
    reachabilityNote: DECLARED_NOT_REACHABLE,
    probedAt: null,
    capability: null,
    maturity: "DESIGNED",
  },
]

export function declaredNodes(): FabricNode[] {
  // Return copies so callers cannot mutate the seed.
  return DECLARED_NODES.map((n) => ({ ...n, declaredHardware: { ...n.declaredHardware } }))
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
      notes: "Measured on the machine running the hub. Distinct from declared operator workstations.",
    },
    reachability: "probed",
    reachabilityNote: "probed on this host",
    probedAt: now,
    capability,
    maturity: "TESTED",
  }
}

/**
 * Registry view: declared operator nodes plus the probed local host.
 * Declared nodes stay declared_not_reachable until a future remote heartbeat
 * is implemented and actually succeeds.
 */
export async function listNodes(hooks?: ProbeHooks): Promise<FabricNode[]> {
  const local = await buildLocalNode(hooks)
  return [local, ...declaredNodes()]
}

export function getNode(nodes: FabricNode[], id: string): FabricNode | undefined {
  return nodes.find((n) => n.id === id)
}
