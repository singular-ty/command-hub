import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { applyServiceExpiry } from "@/lib/heimdall-health/probe"
import type { HealthHooks } from "@/lib/heimdall-health/probe"
import { approveRestart, healthSnapshot, requestRestart } from "@/lib/heimdall-health/control"
import type { ServiceProbe } from "@/lib/heimdall-health/types"

function hooks(dir: string, over: Partial<HealthHooks> = {}): HealthHooks {
  return {
    readCpuInfo: () => "processor\t: 0\nmodel name\t: Test CPU\n",
    readMemInfo: () => "MemTotal:       1024 kB\nMemAvailable:    512 kB\n",
    readOsRelease: () => 'PRETTY_NAME="Test OS"\n',
    hostname: () => "health-host",
    arch: () => "x86_64",
    logicalCpus: () => 1,
    nvidiaSmi: async () => null,
    now: () => 1_000,
    pid: () => 4242,
    uptimeSec: () => 12,
    busStatus: () => ({ ok: true, count: 0, store: "/tmp/bus-test" }),
    fetchJson: async () => ({ ok: false, status: null, body: null, latencyMs: 2, error: "connection refused" }),
    ...over,
    env: { COMPUTE_FABRIC_DATA_DIR: dir, HEIMDALL_HEALTH_DIR: path.join(dir, "health"), ...(over.env || {}) },
  }
}

describe("Heimdall health probes", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "heimdall-h-"))
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("reports the hub process as probed and Ollama as offline when unreachable", async () => {
    const snap = await healthSnapshot(hooks(dir))
    const hub = snap.services.find((s) => s.id === "hub-process")
    const ollama = snap.services.find((s) => s.id === "ollama")
    expect(hub?.status).toBe("probed")
    expect(hub?.reachable).toBe(true)
    expect(hub?.detail).toMatch(/pid 4242/)
    expect(ollama?.status).toBe("offline")
    expect(ollama?.reachable).toBe(false)
    expect(ollama?.error).toBe("connection refused")
    expect(snap.services.some((s) => s.status === "probed" && s.id === "signalframe-bus")).toBe(true)
    expect(snap.services.some((s) => s.id === "compute-fabric" && s.status === "probed")).toBe(true)
  })

  it("records a live Ollama probe when the runtime answers", async () => {
    const snap = await healthSnapshot(
      hooks(dir, {
        fetchJson: async (url) => {
          if (url.includes("/api/tags")) {
            return { ok: true, status: 200, latencyMs: 7, body: { models: [{ name: "qwen2.5:0.5b" }] } }
          }
          return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
        },
      }),
    )
    const ollama = snap.services.find((s) => s.id === "ollama")
    expect(ollama?.status).toBe("probed")
    expect(ollama?.detail).toMatch(/qwen2.5:0.5b/)
  })

  it("expires a stale service heartbeat to offline", () => {
    const probe: ServiceProbe = {
      id: "ollama",
      label: "Local Ollama",
      status: "probed",
      reachable: true,
      lastHeartbeatAt: 1_000,
      heartbeatExpiresAt: 61_000,
      latencyMs: 1,
      detail: "was up",
      error: null,
    }
    const stale = applyServiceExpiry(probe, 1_000 + 60_000 + 1, 60_000)
    expect(stale.status).toBe("offline")
    expect(stale.reachable).toBe(false)
  })
})

describe("restart control — no auto-kill", () => {
  let dir: string
  let env: Record<string, string>
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "heimdall-r-"))
    env = { COMPUTE_FABRIC_DATA_DIR: dir, HEIMDALL_HEALTH_DIR: path.join(dir, "health") }
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("queues a pending restart and will not execute without commander approval", () => {
    const req = requestRestart("ollama", "operator", env, 10)
    expect(req.outcome).toBe("pending")
    expect(req.executed).toBe(false)
    expect(req.commanderApproved).toBe(false)
    const denied = approveRestart(req.id, { commanderApproved: false, approvedBy: "operator" }, env, 11)
    expect("ok" in denied && denied.ok === false).toBe(false)
    if ("ok" in denied) throw new Error("expected action")
    expect(denied.outcome).toBe("denied")
    expect(denied.executed).toBe(false)
  })

  it("records an approved restart without signalling any process", () => {
    const req = requestRestart("ollama", "operator", env, 20)
    const approved = approveRestart(req.id, { commanderApproved: true, approvedBy: "commander" }, env, 21)
    if ("ok" in approved) throw new Error("expected action")
    expect(approved.outcome).toBe("approved_not_executed")
    expect(approved.commanderApproved).toBe(true)
    expect(approved.executed).toBe(false)
    expect(approved.reason).toMatch(/auto-kill is disabled/i)
  })
})
