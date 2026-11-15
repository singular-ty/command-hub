import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { ghostRelayRoute } from "@/lib/ghostrelay"
import { isDeepModel, isSmallFastModel, pickDeepLocal, pickSmallLocal, pickVisionLocal } from "@/lib/ghostrelay/classes"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import type { ModelRecord } from "@/lib/compute-fabric/types"

function model(name: string, over: Partial<ModelRecord> = {}): ModelRecord {
  return {
    id: name,
    name,
    capabilities: /llava|minicpm-v/.test(name) ? ["vision", "text"] : ["text"],
    presence: "present",
    available: true,
    runtime: "ollama",
    nodeId: "hub-local",
    baseUrl: "http://127.0.0.1:11434",
    source: "probed",
    ...over,
  }
}

function hooks(dir: string, over: Partial<ProbeHooks> = {}): ProbeHooks {
  return {
    readCpuInfo: () => "processor\t: 0\nmodel name\t: Test CPU\n",
    readMemInfo: () => "MemTotal:       1024 kB\nMemAvailable:    512 kB\n",
    readOsRelease: () => 'PRETTY_NAME="Test OS"\n',
    hostname: () => "relay-host",
    arch: () => "x86_64",
    logicalCpus: () => 1,
    nvidiaSmi: async () => null,
    now: () => 5_000,
    fetchJson: async () => ({ ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }),
    ...over,
    env: { COMPUTE_FABRIC_DATA_DIR: dir, ...(over.env || {}) },
  }
}

function withTags(dir: string, models: string[], env: Record<string, string> = {}): ProbeHooks {
  return hooks(dir, {
    env,
    fetchJson: async (url) => {
      if (url.includes("/api/tags")) {
        return { ok: true, status: 200, latencyMs: 3, body: { models: models.map((name) => ({ name })) } }
      }
      return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
    },
  })
}

describe("route class heuristics", () => {
  it("treats qwen 0.5b as small and Mixtral as deep", () => {
    expect(isSmallFastModel(model("qwen2.5:0.5b"))).toBe(true)
    expect(isDeepModel(model("qwen2.5:0.5b"))).toBe(false)
    expect(isDeepModel(model("mixtral:8x7b"))).toBe(true)
    expect(isSmallFastModel(model("mixtral:8x7b"))).toBe(false)
    expect(pickSmallLocal([model("qwen2.5:0.5b"), model("mixtral:8x7b")], "text")?.name).toBe("qwen2.5:0.5b")
    expect(pickDeepLocal([model("qwen2.5:0.5b"), model("mixtral:8x7b")], "text")?.name).toBe("mixtral:8x7b")
    expect(pickVisionLocal([model("qwen2.5:0.5b")])).toBeNull()
    expect(pickVisionLocal([model("llava:7b")])?.name).toBe("llava:7b")
  })
})

describe("GhostRelay route classes", () => {
  let dir: string
  let prevBus: string | undefined
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ghostrelay-c-"))
    setFabricDataDirForTests(dir)
    prevBus = process.env.S3V3N_TEAM_BUS_DIR
    process.env.S3V3N_TEAM_BUS_DIR = path.join(dir, "team-bus")
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    if (prevBus === undefined) delete process.env.S3V3N_TEAM_BUS_DIR
    else process.env.S3V3N_TEAM_BUS_DIR = prevBus
    rmSync(dir, { recursive: true, force: true })
  })

  it("PRIVATE stays local even when privacy=remote-ok and RunPod is configured", async () => {
    const { decision } = await ghostRelayRoute(
      { privacy: "remote-ok", capability: "text", routeClass: "private" },
      withTags(dir, ["qwen2.5:0.5b"], { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc" }),
    )
    expect(decision.outcome).toBe("routed_local")
    expect(decision.privacy).toBe("local-only")
    expect(decision.allowedRemote).toBe(false)
    expect(decision.chosenTarget?.runtime).toBe("ollama")
    expect(decision.chosenTarget?.runtime).not.toBe("runpod")
  })

  it("PRIVATE-tagged context never goes remote even under FAST + remote-ok + Groq key", async () => {
    const { decision } = await ghostRelayRoute(
      { privacy: "remote-ok", capability: "text", routeClass: "fast", contextTags: ["private"] },
      hooks(dir, { env: { GROQ_API_KEY: "secret-groq-key" } }),
    )
    expect(decision.outcome).toBe("policy_denied")
    expect(decision.chosenTarget).toBeNull()
    expect(decision.reason).toMatch(/PRIVATE/i)
    expect(JSON.stringify(decision)).not.toContain("secret-groq-key")
  })

  it("FAST uses a present small local model", async () => {
    const { decision } = await ghostRelayRoute(
      { privacy: "local-only", capability: "text", routeClass: "fast" },
      withTags(dir, ["qwen2.5:0.5b"]),
    )
    expect(decision.outcome).toBe("routed_local")
    expect(decision.chosenTarget?.model).toBe("qwen2.5:0.5b")
  })

  it("FAST falls back to Groq only when remote-ok and GROQ_API_KEY is set", async () => {
    const denied = await ghostRelayRoute({ privacy: "local-only", routeClass: "fast" }, hooks(dir))
    expect(denied.decision.outcome).toBe("policy_denied")
    expect(denied.decision.chosenTarget).toBeNull()

    const missing = await ghostRelayRoute({ privacy: "remote-ok", routeClass: "fast" }, hooks(dir))
    expect(missing.decision.outcome).toBe("not_configured")

    const ok = await ghostRelayRoute(
      { privacy: "remote-ok", routeClass: "fast" },
      hooks(dir, { env: { GROQ_API_KEY: "secret-groq-key" } }),
    )
    expect(ok.decision.outcome).toBe("routed_remote")
    expect(ok.decision.chosenTarget?.adapterId).toBe("groq")
    expect(ok.decision.chosenTarget?.runtime).toBe("groq")
    expect(JSON.stringify(ok.decision)).not.toContain("secret-groq-key")
  })

  it("DEEP does not treat a 0.5b local model as a deep target", async () => {
    const { decision } = await ghostRelayRoute(
      { privacy: "local-only", routeClass: "deep" },
      withTags(dir, ["qwen2.5:0.5b"]),
    )
    expect(decision.outcome).toBe("policy_denied")
    expect(decision.chosenTarget).toBeNull()
    expect(decision.reason).toMatch(/deep/i)
  })

  it("DEEP routes to a present Mixtral locally, and to RunPod only when remote-ok and configured", async () => {
    const local = await ghostRelayRoute(
      { privacy: "local-only", routeClass: "deep" },
      withTags(dir, ["mixtral:8x7b"]),
    )
    expect(local.decision.outcome).toBe("routed_local")
    expect(local.decision.chosenTarget?.model).toBe("mixtral:8x7b")

    const remote = await ghostRelayRoute(
      { privacy: "remote-ok", routeClass: "deep" },
      withTags(dir, ["qwen2.5:0.5b"], { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc" }),
    )
    expect(remote.decision.outcome).toBe("routed_remote")
    expect(remote.decision.chosenTarget?.runtime).toBe("runpod")
  })

  it("VISION uses a present LLaVA tag and does not invent one", async () => {
    const missing = await ghostRelayRoute(
      { privacy: "local-only", routeClass: "vision" },
      withTags(dir, ["qwen2.5:0.5b"]),
    )
    expect(missing.decision.outcome).toBe("policy_denied")
    expect(missing.decision.capability).toBe("vision")

    const present = await ghostRelayRoute(
      { privacy: "local-only", routeClass: "vision" },
      withTags(dir, ["llava:7b"]),
    )
    expect(present.decision.outcome).toBe("routed_local")
    expect(present.decision.chosenTarget?.model).toBe("llava:7b")
  })

  it("GPU HEAVY does not invent a local GPU and requires a configured RunPod when remote-ok", async () => {
    const localOnly = await ghostRelayRoute({ privacy: "local-only", routeClass: "gpu-heavy" }, hooks(dir))
    expect(localOnly.decision.outcome).toBe("policy_denied")
    expect(localOnly.decision.reason).toMatch(/no local GPU/i)

    const unset = await ghostRelayRoute({ privacy: "remote-ok", routeClass: "gpu-heavy" }, hooks(dir))
    expect(unset.decision.outcome).toBe("not_configured")

    const ok = await ghostRelayRoute(
      { privacy: "remote-ok", routeClass: "gpu-heavy" },
      hooks(dir, { env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc" } }),
    )
    expect(ok.decision.outcome).toBe("routed_remote")
    expect(ok.decision.chosenTarget?.runtime).toBe("runpod")
  })
})
