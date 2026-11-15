import { describe, it, expect } from "vitest"
import {
  RETIRED_NODES,
  RETIRED_NOTE,
  CONFIGURED_NOT_REACHABLE,
  LOCAL_NODE_ID,
  retiredNodes,
  isActiveNode,
  parseNodeConfigList,
  listNodes,
  buildLocalNode,
  probeLocalCapability,
  applyHeartbeatExpiry,
  recordHeartbeat,
  DEFAULT_HEARTBEAT_TTL_MS,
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

describe("retired historical nodes", () => {
  it("keeps recovered devices as retired history, not current inventory", () => {
    const ids = retiredNodes().map((n) => n.id)
    expect(ids).toEqual([
      "EchoNexus_Prime_42",
      "P16",
      "Heimdallr_P14",
      "Pixel10",
      "Pixel9",
      "EchoCommPi",
      "T7",
    ])
    expect(RETIRED_NODES).toHaveLength(7)
    expect(retiredNodes().every((n) => n.reachability === "retired")).toBe(true)
    expect(retiredNodes().every((n) => n.reachabilityNote === RETIRED_NOTE)).toBe(true)
    expect(retiredNodes().every((n) => !isActiveNode(n))).toBe(true)
    expect(retiredNodes().every((n) => n.capability === null && n.probedAt === null)).toBe(true)
  })

  it("records historical hardware for EchoNexus_Prime_42 and T7 without treating them as live", () => {
    const prime = retiredNodes().find((n) => n.id === "EchoNexus_Prime_42")!
    expect(prime.declaredHardware.gpu).toBe("NVIDIA RTX 4070")
    expect(prime.declaredHardware.machine).toBe("ASUS Z790")
    expect(prime.declaredHardware.notes).toMatch(/Retired/)
    const t7 = retiredNodes().find((n) => n.id === "T7")!
    expect(t7.role).toBe("storage")
    expect(t7.declaredHardware.machine).toMatch(/T7 Shield/)
  })

  it("does not let callers mutate the retired list", () => {
    const copy = retiredNodes()
    copy[0].id = "mutated"
    expect(RETIRED_NODES[0].id).toBe("EchoNexus_Prime_42")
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
  it("returns only the probed local host when no extra nodes are configured", async () => {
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
    expect(nodes.map((n) => n.id)).toEqual([LOCAL_NODE_ID])
    expect(nodes[0].reachability).toBe("probed")
    expect(nodes[0].capability?.cpu.modelName).toBe("Intel(R) Xeon(R) Processor")
    expect(nodes[0].capability?.ram.memTotalBytes).toBe(16386416 * 1024)
    expect(nodes[0].capability?.gpu.present).toBe(false)
    expect(nodes[0].capability?.runtimes.find((r) => r.runtime === "ollama")?.models).toEqual(["qwen2.5:0.5b"])
    expect(nodes[0].capability?.hostname).toBe("test-host")
    expect(nodes.some((n) => n.reachability === "retired")).toBe(false)
    expect(nodes.some((n) => n.id === "EchoNexus_Prime_42" || n.id === "T7")).toBe(false)
  })

  it("probes an operator-configured endpoint and does not invent reachability", async () => {
    const nodes = await listNodes(
      hooks({
        env: {
          COMPUTE_FABRIC_NODES: JSON.stringify([
            { id: "phone-termux", label: "Phone Termux Ollama", role: "field", runtime: "ollama", baseUrl: "http://10.0.0.20:11434" },
          ]),
        },
        fetchJson: async (url) => {
          if (url.includes("10.0.0.20:11434")) {
            return { ok: true, status: 200, latencyMs: 9, body: { models: [{ name: "qwen2.5:0.5b" }] } }
          }
          return { ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }
        },
      }),
    )
    expect(nodes.map((n) => n.id)).toEqual([LOCAL_NODE_ID, "phone-termux"])
    const phone = nodes[1]
    expect(phone.reachability).toBe("probed")
    expect(phone.role).toBe("field")
    expect(phone.capability?.runtimes[0].models).toEqual(["qwen2.5:0.5b"])
  })

  it("marks a configured but unreachable endpoint as configured_not_reachable", async () => {
    const nodes = await listNodes(
      hooks({
        env: {
          COMPUTE_FABRIC_NODES: JSON.stringify([{ id: "runpod-primary", baseUrl: "https://example.invalid/v1", runtime: "vllm" }]),
        },
      }),
    )
    expect(nodes[1].id).toBe("runpod-primary")
    expect(nodes[1].reachability).toBe("configured_not_reachable")
    expect(nodes[1].reachabilityNote).toBe(CONFIGURED_NOT_REACHABLE)
    expect(nodes[1].capability?.runtimes[0].reachable).toBe(false)
  })

  it("parses a node-config list and rejects records without id+baseUrl", () => {
    const cfgs = parseNodeConfigList(
      JSON.stringify([
        { id: "phone-termux", baseUrl: "http://10.0.0.20:11434/", role: "field" },
        { id: "hub-local", baseUrl: "http://127.0.0.1:11434" },
        { id: "missing-url" },
        { baseUrl: "http://x" },
      ]),
    )
    expect(cfgs).toEqual([
      { id: "phone-termux", baseUrl: "http://10.0.0.20:11434", runtime: "ollama", role: "field", label: "phone-termux", machine: undefined, notes: undefined },
    ])
  })

  it("buildLocalNode labels the host honestly", async () => {
    const node = await buildLocalNode(hooks())
    expect(node.label).toBe("Command Hub host (test-host)")
    expect(node.role).toBe("local_probe")
    expect(node.declaredHardware.machine).toMatch(/this Command Hub process host/)
  })
})

describe("node heartbeats", () => {
  it("keeps a fresh heartbeat as probed and expires a stale one to offline", async () => {
    const node = await buildLocalNode(hooks())
    expect(node.lastHeartbeatAt).toBe(1_700_000_000_000)
    const fresh = applyHeartbeatExpiry(node, 1_700_000_000_000 + 1_000, DEFAULT_HEARTBEAT_TTL_MS)
    expect(fresh.reachability).toBe("probed")
    const stale = applyHeartbeatExpiry(node, 1_700_000_000_000 + DEFAULT_HEARTBEAT_TTL_MS + 1, DEFAULT_HEARTBEAT_TTL_MS)
    expect(stale.reachability).toBe("offline")
    expect(stale.reachabilityNote).toMatch(/offline/)
    expect(stale.capability).toEqual(node.capability)
  })

  it("does not move retired historical machines to offline via TTL", () => {
    const retired = retiredNodes()[0]
    const after = applyHeartbeatExpiry(retired, Date.now() + 10_000_000, 1)
    expect(after.reachability).toBe("retired")
    expect(recordHeartbeat(retired, Date.now()).reachability).toBe("retired")
  })

  it("recordHeartbeat refreshes an expired node", async () => {
    const node = await buildLocalNode(hooks())
    const stale = applyHeartbeatExpiry(node, 1_700_000_000_000 + DEFAULT_HEARTBEAT_TTL_MS + 1, DEFAULT_HEARTBEAT_TTL_MS)
    expect(stale.reachability).toBe("offline")
    const revived = recordHeartbeat(stale, 1_700_000_060_000, DEFAULT_HEARTBEAT_TTL_MS)
    expect(revived.reachability).toBe("probed")
    expect(revived.lastHeartbeatAt).toBe(1_700_000_060_000)
  })
})
