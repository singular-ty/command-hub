import { describe, expect, it } from "vitest"
import { connectionFromSnapshot, fabricNodeToView } from "@/lib/sigpod/module-view"
import type { FabricNode, FabricSnapshot, ModelRecord } from "@/lib/compute-fabric/types"

const HOLD = "HOLD_VYRNA_UNSYNC"

function node(partial: Partial<FabricNode> = {}): FabricNode {
  return {
    id: "hub-local",
    label: "hub-local",
    role: "local_probe",
    declaredHardware: { machine: "this box" },
    reachability: "probed",
    reachabilityNote: "probed via procfs + ollama",
    probedAt: 10,
    lastHeartbeatAt: 10,
    capability: {
      cpu: { source: "procfs", modelName: "test-cpu", architecture: "x86_64", logicalCpus: 2, hypervisor: "kvm" },
      ram: { source: "procfs", memTotalBytes: 16 * 1024 ** 3, memAvailableBytes: 8 * 1024 ** 3 },
      gpu: { source: "unavailable", present: false, devices: [], error: "nvidia-smi not found" },
      osPrettyName: "Debian",
      hostname: "box",
      runtimes: [],
    },
    maturity: "TESTED",
    ...partial,
  }
}

function snap(over: Partial<FabricSnapshot> = {}): FabricSnapshot {
  return {
    ok: true,
    service: "compute-fabric",
    generatedAt: 99,
    localNodeId: "hub-local",
    nodes: [node()],
    retiredNodes: [],
    models: [],
    runpod: {
      configured: false,
      status: "not_configured",
      endpointSet: false,
      apiKeyPresent: false,
      endpointEnv: null,
      apiKeyEnv: null,
      baseUrl: null,
      note: "RUNPOD_ENDPOINT unset",
    },
    routes: [],
    jobs: [],
    artifacts: [],
    nodeConfigPath: "/tmp/nodes.json",
    hold: HOLD,
    lattice_sync: false,
    ...over,
  }
}

describe("SigPodModule measured view", () => {
  it("labels connection from probed nodes, never MESH ACTIVE", () => {
    expect(connectionFromSnapshot(null).label).toBe("NO SNAPSHOT")
    expect(connectionFromSnapshot(null, "http 500").label).toBe("API ERROR")
    expect(connectionFromSnapshot(snap()).label).toBe("PROBED")
    expect(connectionFromSnapshot(snap()).isProbed).toBe(true)
    const offline = snap({
      nodes: [node({ reachability: "offline", reachabilityNote: "heartbeat expired" })],
    })
    expect(connectionFromSnapshot(offline).label).toBe("NO LIVE NODE")
    expect(connectionFromSnapshot(offline).isProbed).toBe(false)
  })

  it("maps a fabric node without inventing a GPU", () => {
    const models: ModelRecord[] = [
      {
        id: "qwen",
        name: "qwen2.5:0.5b",
        capabilities: ["text"],
        presence: "present",
        available: true,
        runtime: "ollama",
        nodeId: "hub-local",
        baseUrl: "http://127.0.0.1:11434",
        source: "probed",
      },
    ]
    const v = fabricNodeToView(node(), models)
    expect(v.gpuType).toMatch(/no GPU observed/i)
    expect(v.memoryLabel).toMatch(/GiB \(procfs\)/)
    expect(v.models).toEqual(["qwen2.5:0.5b"])
    expect(v.gpuType).not.toMatch(/RTX 4090/)
  })
})
