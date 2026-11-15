import { describe, expect, it } from "vitest"
import { computeJobFrameView } from "@/lib/signalframe/compute-job-frame"
import { getTemplateById, createFrameFromTemplate } from "@/lib/frame-templates"
import type { ArtifactRecord, FabricJob, FabricNode, FabricSnapshot, RouteDecision } from "@/lib/compute-fabric/types"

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

describe("compute/job Frame view-model", () => {
  it("does not invent a live job when the snapshot is missing", () => {
    const v = computeJobFrameView(null)
    expect(v.hasSnapshot).toBe(false)
    expect(v.job.id).toBeNull()
    expect(v.route.outcome).toBeNull()
    expect(v.model).toBeNull()
    expect(v.transport).toBeNull()
    expect(v.note.toLowerCase()).toMatch(/does not invent/)
    expect(JSON.stringify(v)).not.toMatch(/MESH ACTIVE/i)
  })

  it("shows route, model, node, transport, and provenance from measured records", () => {
    const route: RouteDecision = {
      at: 50,
      requestId: "req-9",
      capability: "text",
      privacy: "local-only",
      allowedRemote: false,
      chosenTarget: {
        nodeId: "hub-local",
        runtime: "ollama",
        baseUrl: "http://127.0.0.1:11434",
        model: "qwen2.5:0.5b",
      },
      reason: "local-first: present model qwen2.5:0.5b",
      outcome: "routed_local",
    }
    const job: FabricJob = {
      id: "job-1",
      type: "chat",
      capability: "text",
      privacy: "local-only",
      inputs: [{ artifactId: "art-1", sha256: "abc123" }],
      status: "dispatching",
      createdAt: 51,
      startedAt: 51,
      finishedAt: null,
      route,
      provenance: {
        sourceNodeId: "hub-local",
        model: "qwen2.5:0.5b",
        routeRequestId: "req-9",
        decidedAt: 50,
      },
      error: null,
      artifactId: "art-1",
      resultPreview: null,
    }
    const artifact: ArtifactRecord = {
      id: "art-1",
      sha256: "abc123",
      mime: "text/plain",
      size: 4,
      createdAt: 51,
      sourceNodeId: "hub-local",
      model: "qwen2.5:0.5b",
      storagePath: "/tmp/art-1",
    }
    const v = computeJobFrameView(snap({ routes: [route], jobs: [job], artifacts: [artifact] }))
    expect(v.route.requestId).toBe("req-9")
    expect(v.route.outcome).toBe("routed_local")
    expect(v.model).toBe("qwen2.5:0.5b")
    expect(v.node.id).toBe("hub-local")
    expect(v.transport).toBe("ollama")
    expect(v.provenance.routeRequestId).toBe("req-9")
    expect(v.provenance.artifactId).toBe("art-1")
    expect(v.provenance.sha256).toBe("abc123")
    expect(JSON.stringify(v)).not.toContain("raw model output")
  })

  it("empty snapshot-with-no-jobs stays honest", () => {
    const v = computeJobFrameView(snap())
    expect(v.hasSnapshot).toBe(true)
    expect(v.job.id).toBeNull()
    expect(v.note).toMatch(/no route or job/i)
    expect(v.runpod?.status).toBe("not_configured")
  })
})

describe("compute-job template", () => {
  it("is an operations template and does not claim a live mesh", () => {
    const t = getTemplateById("compute-job")
    expect(t).toBeDefined()
    expect(t?.category).toBe("operations")
    expect(t?.defaultSeat).toBe("ollama")
    const text = JSON.stringify(t)
    expect(text).not.toMatch(/MESH ACTIVE/i)
    expect(text).toMatch(/route/i)
    expect(text).toMatch(/provenance/i)
    const frame = createFrameFromTemplate(t!)
    expect(frame.templateId).toBe("compute-job")
    expect(frame.preferSeat).toBe("ollama")
  })
})
