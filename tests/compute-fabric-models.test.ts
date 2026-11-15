import { describe, it, expect } from "vitest"
import {
  DECLARED_MODEL_ROSTER,
  inferCapabilities,
  matchesDeclared,
  modelsFromNodes,
  presentModels,
  notInstalledModels,
} from "@/lib/compute-fabric/models"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import type { FabricNode, RuntimeEndpoint } from "@/lib/compute-fabric/types"

function runtime(partial: Partial<RuntimeEndpoint> & { runtime: RuntimeEndpoint["runtime"] }): RuntimeEndpoint {
  return {
    baseUrl: "http://127.0.0.1:11434",
    reachable: true,
    latencyMs: 5,
    models: [],
    error: null,
    probedAt: 1,
    urlSource: "test",
    ...partial,
  }
}

function localWith(runtimes: RuntimeEndpoint[]): FabricNode[] {
  const local: FabricNode = {
    id: LOCAL_NODE_ID,
    label: "Command Hub host",
    role: "local_probe",
    declaredHardware: { machine: "test" },
    reachability: "probed",
    reachabilityNote: "probed on this host",
    probedAt: 1,
    capability: {
      cpu: { source: "procfs", modelName: "test", architecture: "x86_64", logicalCpus: 2, hypervisor: null },
      ram: { source: "procfs", memTotalBytes: 1, memAvailableBytes: 1 },
      gpu: { source: "unavailable", present: false, devices: [], error: "nvidia-smi not present" },
      osPrettyName: "Debian GNU/Linux 13 (trixie)",
      hostname: "test-host",
      runtimes,
    },
    maturity: "TESTED",
  }
  return [local]
}

describe("declared roster", () => {
  it("lists historical adapter profiles as not_installed when they are not probed", () => {
    const models = modelsFromNodes(localWith([]))
    expect(presentModels(models)).toEqual([])
    const names = notInstalledModels(models).map((m) => m.name)
    expect(names).toEqual(DECLARED_MODEL_ROSTER.map((p) => p.name))
    expect(names).toEqual([
      "Mistral-7B",
      "Mixtral",
      "moondream2",
      "LLaVA",
      "MiniCPM-V 4.5",
      "MiniCPM-o 2.6",
      "Whisper.cpp",
      "Stable Diffusion WebUI",
      "Phi-2",
    ])
    for (const m of notInstalledModels(models)) {
      expect(m.presence).toBe("not_installed")
      expect(m.available).toBe(false)
      expect(m.source).toBe("declared_roster")
      expect(m.nodeId).toBeNull()
      expect(m.runtime).toBeNull()
    }
  })
})

describe("present models from probed runtimes", () => {
  it("records models actually returned by a reachable Ollama endpoint", () => {
    const models = modelsFromNodes(
      localWith([
        runtime({
          runtime: "ollama",
          models: ["qwen2.5:0.5b", "nomic-embed-text:latest"],
        }),
      ]),
    )
    const present = presentModels(models)
    expect(present.map((m) => m.name)).toEqual(["qwen2.5:0.5b", "nomic-embed-text:latest"])
    expect(present.every((m) => m.presence === "present" && m.available === true && m.source === "probed")).toBe(true)
    expect(present.every((m) => m.nodeId === LOCAL_NODE_ID && m.runtime === "ollama")).toBe(true)
    expect(inferCapabilities("qwen2.5:0.5b")).toEqual(["text"])
    expect(inferCapabilities("nomic-embed-text:latest")).toEqual(["embedding"])
    expect(present.find((m) => m.name.startsWith("nomic"))?.capabilities).toEqual(["embedding"])
  })

  it("ignores models advertised by unreachable runtimes", () => {
    const models = modelsFromNodes(
      localWith([
        runtime({
          runtime: "lmstudio",
          baseUrl: "http://127.0.0.1:1234",
          reachable: false,
          models: ["should-not-appear"],
          error: "connection refused",
        }),
      ]),
    )
    expect(presentModels(models)).toEqual([])
  })

  it("does not also list a declared profile as not_installed once a matching tag is present", () => {
    const models = modelsFromNodes(
      localWith([runtime({ runtime: "ollama", models: ["mistral:7b-instruct"] })]),
    )
    expect(presentModels(models).map((m) => m.name)).toEqual(["mistral:7b-instruct"])
    expect(notInstalledModels(models).map((m) => m.name)).not.toContain("Mistral-7B")
    expect(notInstalledModels(models).map((m) => m.name)).toContain("Mixtral")
  })

  it("does not treat qwen as a Mistral/Phi/Whisper hit", () => {
    expect(matchesDeclared("qwen2.5:0.5b", DECLARED_MODEL_ROSTER.find((p) => p.id === "mistral-7b")!)).toBe(false)
    expect(matchesDeclared("qwen2.5:0.5b", DECLARED_MODEL_ROSTER.find((p) => p.id === "phi-2")!)).toBe(false)
    expect(matchesDeclared("mistral:7b", DECLARED_MODEL_ROSTER.find((p) => p.id === "mistral-7b")!)).toBe(true)
  })
})
