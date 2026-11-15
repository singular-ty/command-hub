import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { ghostRelayRoute, listAdapters } from "@/lib/ghostrelay"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"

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

describe("GhostRelay adapters", () => {
  let dir: string
  let prevBus: string | undefined
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ghostrelay-"))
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

  it("probes local Ollama and reports remote providers as not_configured when env is unset", async () => {
    const adapters = await listAdapters(
      hooks(dir, {
        fetchJson: async (url) => {
          if (url.includes("/api/tags")) {
            return { ok: true, status: 200, latencyMs: 3, body: { models: [{ name: "qwen2.5:0.5b" }] } }
          }
          return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
        },
      }),
    )
    const ollama = adapters.find((a) => a.id === "ollama")
    expect(ollama?.status).toBe("probed")
    expect(ollama?.models).toEqual(["qwen2.5:0.5b"])
    for (const id of ["runpod", "openai", "xai", "groq", "anthropic", "openrouter", "venice", "openai-compatible"]) {
      const a = adapters.find((x) => x.id === id)
      expect(a?.status).toBe("not_configured")
      expect(a?.configured).toBe(false)
    }
    expect(JSON.stringify(adapters)).not.toMatch(/sk-|secret|placeholder/)
  })

  it("marks RunPod configured only when an endpoint env is set, without returning the key", async () => {
    const adapters = await listAdapters(
      hooks(dir, { env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc", RUNPOD_API_KEY: "secret-test-key" } }),
    )
    const runpod = adapters.find((a) => a.id === "runpod")
    expect(runpod?.status).toBe("configured")
    expect(runpod?.apiKeyPresent).toBe(true)
    expect(runpod?.baseUrl).toBe("https://api.example-runpod.test/v2/abc")
    expect(JSON.stringify(runpod)).not.toContain("secret-test-key")
  })
})

describe("GhostRelay routing", () => {
  let dir: string
  let prevBus: string | undefined
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "ghostrelay-r-"))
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

  it("routes local-only to a present Ollama model and will not silently go remote", async () => {
    const h = hooks(dir, {
      fetchJson: async (url) => {
        if (url.includes("/api/tags")) {
          return { ok: true, status: 200, latencyMs: 3, body: { models: [{ name: "qwen2.5:0.5b" }] } }
        }
        return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
      },
    })
    const { decision } = await ghostRelayRoute({ privacy: "local-only", capability: "text" }, h)
    expect(decision.outcome).toBe("routed_local")
    expect(decision.chosenTarget?.runtime).toBe("ollama")
    expect(decision.chosenTarget?.model).toBe("qwen2.5:0.5b")
    expect(decision.allowedRemote).toBe(false)
  })

  it("returns not_configured when remote is allowed but no remote adapter is set", async () => {
    const { decision } = await ghostRelayRoute({ privacy: "remote-ok", capability: "vision" }, hooks(dir))
    expect(decision.outcome).toBe("not_configured")
    expect(decision.chosenTarget).toBeNull()
  })
})
