import { describe, it, expect } from "vitest"
import {
  DECLARED_NODES,
  DECLARED_NOT_REACHABLE,
  LOCAL_NODE_ID,
  declaredNodes,
  listNodes,
  buildLocalNode,
  probeLocalCapability,
} from "@/lib/compute-fabric/nodes"
import {
  extractModelNames,
  runtimeTargets,
  probeCpu,
  probeRam,
  probeGpu,
  probeRuntime,
  type ProbeHooks,
} from "@/lib/compute-fabric/probe"

const CPUINFO = `processor	: 0
model name	: Intel(R) Xeon(R) Processor
flags		: fpu vme de hypervisor
processor	: 1
model name	: Intel(R) Xeon(R) Processor
flags		: fpu vme de hypervisor
`

const MEMINFO = `MemTotal:       16386416 kB
MemAvailable:    9817740 kB
MemFree:          800604 kB
`

function hooks(over: Partial<ProbeHooks> = {}): ProbeHooks {
  return {
    readCpuInfo: () => CPUINFO,
    readMemInfo: () => MEMINFO,
    readOsRelease: () => 'PRETTY_NAME="Debian GNU/Linux 13 (trixie)"\n',
    hostname: () => "test-host",
    arch: () => "x86_64",
    logicalCpus: () => 2,
    nvidiaSmi: async () => null,
    now: () => 1_700_000_000_000,
    env: {},
    fetchJson: async () => ({
      ok: false,
      status: null,
      body: null,
      latencyMs: 1,
      error: "connection refused",
    }),
    ...over,
  }
}

describe("node registry seed", () => {
  it("seeds every declared operator node from the recovered topology", () => {
    const ids = declaredNodes().map((n) => n.id)
    expect(ids).toEqual([
      "EchoNexus_Prime_42",
      "P16",
      "Heimdallr_P14",
      "Pixel10",
      "Pixel9",
      "EchoCommPi",
      "T7",
    ])
    expect(DECLARED_NODES).toHaveLength(7)
  })

  it("marks declared nodes as declared, not reachable from here, with no invented capability", () => {
    for (const node of declaredNodes()) {
      expect(node.reachability).toBe("declared_not_reachable")
      expect(node.reachabilityNote).toBe(DECLARED_NOT_REACHABLE)
      expect(node.capability).toBeNull()
      expect(node.probedAt).toBeNull()
      expect(node.maturity).toBe("DESIGNED")
    }
  })

  it("records declared hardware without inventing a CPU SKU for EchoNexus_Prime_42", () => {
    const prime = declaredNodes().find((n) => n.id === "EchoNexus_Prime_42")!
    expect(prime.declaredHardware.gpu).toBe("NVIDIA RTX 4070")
    expect(prime.declaredHardware.machine).toBe("ASUS Z790")
    expect(prime.declaredHardware.os).toBe("EndeavourOS")
    expect(prime.declaredHardware.cpu).toBeUndefined()
    expect(prime.role).toBe("primary_gpu")
  })

  it("labels T7 as storage, not a compute node", () => {
    const t7 = declaredNodes().find((n) => n.id === "T7")!
    expect(t7.role).toBe("storage")
    expect(t7.declaredHardware.machine).toMatch(/T7 Shield/)
  })

  it("does not let callers mutate the seed", () => {
    const copy = declaredNodes()
    copy[0].id = "mutated"
    expect(DECLARED_NODES[0].id).toBe("EchoNexus_Prime_42")
  })
})

describe("live probes", () => {
  it("reads CPU and RAM from procfs text and does not invent a GPU", async () => {
    const cpu = probeCpu(hooks())
    expect(cpu.source).toBe("procfs")
    expect(cpu.modelName).toBe("Intel(R) Xeon(R) Processor")
    expect(cpu.logicalCpus).toBe(2)
    expect(cpu.architecture).toBe("x86_64")
    expect(cpu.hypervisor).toBe("hypervisor-flag")

    const ram = probeRam(hooks())
    expect(ram.source).toBe("procfs")
    expect(ram.memTotalBytes).toBe(16386416 * 1024)
    expect(ram.memAvailableBytes).toBe(9817740 * 1024)

    const gpu = await probeGpu(hooks())
    expect(gpu.source).toBe("unavailable")
    expect(gpu.present).toBe(false)
    expect(gpu.devices).toEqual([])
    expect(gpu.error).toBe("nvidia-smi not present")
  })

  it("parses nvidia-smi CSV when the hook returns it", async () => {
    const gpu = await probeGpu(hooks({ nvidiaSmi: async () => "NVIDIA RTX 4070, 12282, 560.35.03\n" }))
    expect(gpu.source).toBe("nvidia-smi")
    expect(gpu.present).toBe(true)
    expect(gpu.devices).toEqual([{ name: "NVIDIA RTX 4070", memoryTotalMiB: 12282, driverVersion: "560.35.03" }])
    expect(gpu.error).toBeNull()
  })

  it("probes only configured llama.cpp / vLLM URLs, plus well-known Ollama and LM Studio ports", () => {
    expect(runtimeTargets(hooks({ env: {} })).map((t) => t.runtime)).toEqual(["ollama", "lmstudio"])
    const all = runtimeTargets(
      hooks({
        env: {
          OLLAMA_BASE_URL: "http://127.0.0.1:11434/",
          LM_STUDIO_BASE_URL: "http://127.0.0.1:1234",
          LLAMACPP_BASE_URL: "http://127.0.0.1:9000",
          VLLM_BASE_URL: "http://127.0.0.1:8000",
        },
      }),
    )
    expect(all.map((t) => [t.runtime, t.baseUrl, t.urlSource])).toEqual([
      ["ollama", "http://127.0.0.1:11434", "OLLAMA_BASE_URL"],
      ["lmstudio", "http://127.0.0.1:1234", "LM_STUDIO_BASE_URL"],
      ["llamacpp", "http://127.0.0.1:9000", "LLAMACPP_BASE_URL"],
      ["vllm", "http://127.0.0.1:8000", "VLLM_BASE_URL"],
    ])
  })

  it("extracts Ollama / OpenAI-compat model names and records a live Ollama probe", async () => {
    expect(extractModelNames("ollama", { models: [{ name: "qwen2.5:0.5b" }, { name: "nomic-embed-text:latest" }] })).toEqual([
      "qwen2.5:0.5b",
      "nomic-embed-text:latest",
    ])
    expect(extractModelNames("vllm", { data: [{ id: "mistral" }] })).toEqual(["mistral"])

    const ep = await probeRuntime("ollama", "http://127.0.0.1:11434", "OLLAMA_BASE_URL", hooks({
      fetchJson: async () => ({
        ok: true,
        status: 200,
        latencyMs: 12,
        body: { models: [{ name: "qwen2.5:0.5b" }, { name: "nomic-embed-text:latest" }] },
      }),
    }))
    expect(ep.reachable).toBe(true)
    expect(ep.models).toEqual(["qwen2.5:0.5b", "nomic-embed-text:latest"])
    expect(ep.error).toBeNull()
    expect(ep.latencyMs).toBe(12)
  })

  it("records unreachable runtimes as unreachable, not online", async () => {
    const cap = await probeLocalCapability(hooks())
    const lm = cap.runtimes.find((r) => r.runtime === "lmstudio")
    expect(lm?.reachable).toBe(false)
    expect(lm?.models).toEqual([])
    expect(lm?.error).toBe("connection refused")
    expect(cap.runtimes.find((r) => r.runtime === "llamacpp")).toBeUndefined()
  })
})

describe("listNodes", () => {
  it("returns the probed local host plus declared nodes, without promoting declared nodes to probed", async () => {
    const nodes = await listNodes(
      hooks({
        fetchJson: async (url) => {
          if (url.includes(":11434")) {
            return {
              ok: true,
              status: 200,
              latencyMs: 5,
              body: { models: [{ name: "qwen2.5:0.5b" }] },
            }
          }
          return { ok: false, status: null, body: null, latencyMs: 2, error: "connection refused" }
        },
      }),
    )
    expect(nodes[0].id).toBe(LOCAL_NODE_ID)
    expect(nodes[0].reachability).toBe("probed")
    expect(nodes[0].capability?.cpu.modelName).toBe("Intel(R) Xeon(R) Processor")
    expect(nodes[0].capability?.ram.memTotalBytes).toBe(16386416 * 1024)
    expect(nodes[0].capability?.gpu.present).toBe(false)
    expect(nodes[0].capability?.runtimes.find((r) => r.runtime === "ollama")?.models).toEqual(["qwen2.5:0.5b"])
    expect(nodes[0].capability?.hostname).toBe("test-host")
    expect(nodes.slice(1).every((n) => n.reachability === "declared_not_reachable")).toBe(true)
    expect(nodes).toHaveLength(8)
  })

  it("buildLocalNode labels the host honestly", async () => {
    const node = await buildLocalNode(hooks())
    expect(node.label).toBe("Command Hub host (test-host)")
    expect(node.role).toBe("local_probe")
    expect(node.declaredHardware.machine).toMatch(/this Command Hub process host/)
  })
})
