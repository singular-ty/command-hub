import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { addNodeConfig, LOCAL_NODE_ID, RETIRED_NOTE } from "@/lib/compute-fabric"
import { attachRouteToJob, submitFabricJob } from "@/lib/compute-fabric/jobs"
import { decideRoute } from "@/lib/compute-fabric/policy"
import { fabricSnapshot } from "@/lib/compute-fabric/snapshot"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import { modelsFromNodes } from "@/lib/compute-fabric/models"

function hooks(dir: string, over: Partial<ProbeHooks> = {}): ProbeHooks {
  return {
    readCpuInfo: () => "processor\t: 0\nmodel name\t: Test CPU\n",
    readMemInfo: () => "MemTotal:       1024 kB\nMemAvailable:    512 kB\n",
    readOsRelease: () => 'PRETTY_NAME="Test OS"\n',
    hostname: () => "snap-host",
    arch: () => "x86_64",
    logicalCpus: () => 1,
    nvidiaSmi: async () => null,
    now: () => 50,
    fetchJson: async () => ({ ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }),
    ...over,
    env: { COMPUTE_FABRIC_DATA_DIR: dir, ...(over.env || {}) },
  }
}

describe("fabric snapshot", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fabric-snap-"))
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("lists only the probed local host as active, and keeps recovered machines retired", async () => {
    const snap = await fabricSnapshot(hooks(dir))
    expect(snap.ok).toBe(true)
    expect(snap.service).toBe("compute-fabric")
    expect(snap.nodes.map((n) => n.id)).toEqual([LOCAL_NODE_ID])
    expect(snap.nodes[0].reachability).toBe("probed")
    expect(snap.retiredNodes.map((n) => n.id)).toContain("EchoNexus_Prime_42")
    expect(snap.retiredNodes.every((n) => n.reachability === "retired" && n.reachabilityNote === RETIRED_NOTE)).toBe(true)
    expect(snap.nodes.some((n) => n.reachability === "retired")).toBe(false)
    expect(snap.runpod.status).toBe("not_configured")
    expect(snap.nodes.some((n) => n.id === "runpod-primary")).toBe(false)
  })

  it("adds a persisted operator node and a configured RunPod endpoint to the active list only when set", async () => {
    addNodeConfig(
      { id: "phone-termux", label: "Phone Termux Ollama", role: "field", baseUrl: "http://10.0.0.20:11434", runtime: "ollama" },
      { COMPUTE_FABRIC_DATA_DIR: dir },
    )
    const h = hooks(dir, {
      env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc" },
      fetchJson: async (url) => {
        if (url.includes("10.0.0.20:11434")) {
          return { ok: true, status: 200, latencyMs: 4, body: { models: [{ name: "qwen2.5:0.5b" }] } }
        }
        return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
      },
    })
    const snap = await fabricSnapshot(h)
    expect(snap.nodes.map((n) => n.id)).toEqual([LOCAL_NODE_ID, "phone-termux", "runpod-primary"])
    expect(snap.nodes.find((n) => n.id === "phone-termux")?.reachability).toBe("probed")
    expect(snap.nodes.find((n) => n.id === "runpod-primary")?.role).toBe("attachable_gpu")
    expect(snap.nodes.find((n) => n.id === "runpod-primary")?.reachability).toBe("configured_not_reachable")
    expect(snap.runpod.configured).toBe(true)
    expect(modelsFromNodes(snap.nodes).some((m) => m.name === "qwen2.5:0.5b" && m.presence === "present")).toBe(true)
  })

  it("includes recorded job history with the route that was actually decided", async () => {
    const env = { COMPUTE_FABRIC_DATA_DIR: dir }
    const job = submitFabricJob({ privacy: "local-only", capability: "vision", id: "job-1" }, env)
    const route = await decideRoute({ privacy: "local-only", capability: "vision" }, [], snapRunpodMissing(), 9)
    attachRouteToJob(job.id, route, "failed", env)
    const snap = await fabricSnapshot(hooks(dir))
    expect(snap.jobs).toHaveLength(1)
    expect(snap.jobs[0].id).toBe("job-1")
    expect(snap.jobs[0].status).toBe("failed")
    expect(snap.jobs[0].route?.outcome).toBe("policy_denied")
  })
})

function snapRunpodMissing() {
  return {
    configured: false,
    status: "not_configured" as const,
    endpointSet: false,
    apiKeyPresent: false,
    endpointEnv: null,
    apiKeyEnv: null,
    baseUrl: null,
    note: "not configured",
  }
}
