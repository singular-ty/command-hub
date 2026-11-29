/**
 * Compute-fabric is the router: adapters, receipts, no silent paid fallback,
 * installed count equals the live tag list, and a frozen policy denies every call.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { executeRouted } from "@/lib/compute-fabric/execute"
import { modelsFedByRegistry, modelListFromNodes } from "@/lib/compute-fabric/models"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import { decideRoute, defaultPolicy, setPolicyHook, setPolicyTimeoutMs, type PolicyDecision, type PolicyRequest } from "@/lib/compute-fabric/policy"
import { listProviders, probeHermes, resolveProvider } from "@/lib/compute-fabric/providers"
import { listReceipts } from "@/lib/compute-fabric/route-log"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import type { ModelRecord, RunPodAdapterStatus } from "@/lib/compute-fabric/types"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"
import { routeChat } from "@/lib/compute/router"
import { chat } from "@/lib/llm"
import { loadRegistry, tagsMatch } from "@/lib/models/registry"
import { ghostRelayHttpComplete } from "@/lib/ghostrelay/http"

const runpodReady: RunPodAdapterStatus = {
  configured: true,
  status: "ready",
  endpointSet: true,
  apiKeyPresent: true,
  endpointEnv: "RUNPOD_ENDPOINT",
  apiKeyEnv: "RUNPOD_API_KEY",
  baseUrl: "https://api.example-runpod.test/v2/abc",
  note: "configured for tests",
}

function present(name: string): ModelRecord {
  return {
    id: `present:${LOCAL_NODE_ID}:ollama:${name}`,
    name,
    capabilities: ["text"],
    presence: "present",
    available: true,
    runtime: "ollama",
    nodeId: LOCAL_NODE_ID,
    baseUrl: "http://127.0.0.1:11434",
    source: "probed",
  }
}

function ndjson(parts: string[], delayMs: number): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  return new ReadableStream({
    async start(controller) {
      for (const part of parts) {
        await new Promise((r) => setTimeout(r, delayMs))
        controller.enqueue(enc.encode(part))
      }
      controller.close()
    },
  })
}

describe("provider registry", () => {
  afterEach(() => setPolicyHook(null))

  it("lists the fabric ids and keeps metered providers unavailable without env", () => {
    const rows = listProviders({})
    const ids = rows.map((r) => r.id)
    for (const id of ["ollama-local", "hermes-local", "openai-api", "anthropic", "xai", "venice", "runpod"]) {
      expect(ids).toContain(id)
    }
    expect(resolveProvider("sigpod", {})?.id).toBe("runpod")
    for (const id of ["openai-api", "anthropic", "xai", "venice", "groq", "runpod"]) {
      expect(resolveProvider(id, {})?.status).not.toBe("available")
    }
    expect(resolveProvider("openai-api", { OPENAI_API_KEY: "sk-test" })?.status).toBe("available")
  })

  it("registers hermes-local as exists-not-enabled and does not route without a live JSON probe", async () => {
    const idle = resolveProvider("hermes-local", { HERMES_API_BASE_URL: "http://127.0.0.1:9/v1", HERMES_API_KEY: "local-key" })
    expect(idle?.status).toBe("unavailable")
    expect(idle?.readiness).toBe("exists-not-enabled")
    expect(idle?.note).toMatch(/exists, not enabled/)
    expect(JSON.stringify(idle)).not.toContain("local-key")

    const html = await probeHermes({ HERMES_API_BASE_URL: "http://127.0.0.1:9/v1", HERMES_API_KEY: "local-key" }, (async () =>
      new Response("<!doctype html><title>Hermes</title>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch)
    expect(html.ok).toBe(false)
    expect(html.readiness).toBe("exists-not-enabled")

    let posts = 0
    const dir = mkdtempSync(path.join(tmpdir(), "hermes-off-"))
    setFabricDataDirForTests(dir)
    try {
      const result = await executeRouted(
        {
          messages: [{ role: "user", content: "hi" }],
          privacy: "local-only",
          providerId: "hermes-local",
          model: "hermes-agent",
          callerId: "test",
          fetchImpl: (async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } })) as typeof fetch,
        },
        {
          env: { HERMES_API_BASE_URL: "http://127.0.0.1:9/v1", HERMES_API_KEY: "local-key", COMPUTE_FABRIC_DATA_DIR: dir },
          postJson: async () => {
            posts += 1
            return { ok: true, status: 200, body: { choices: [{ message: { content: "nope" } }] } }
          },
        },
      )
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("not_configured")
      expect(posts).toBe(0)
      expect(JSON.stringify(result.receipt)).not.toContain("local-key")
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("calls Hermes only after GET /models returns a JSON model list", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "hermes-on-"))
    setFabricDataDirForTests(dir)
    const urls: string[] = []
    try {
      const result = await executeRouted(
        {
          messages: [{ role: "user", content: "ping" }],
          privacy: "local-only",
          providerId: "hermes-local",
          model: "hermes-agent",
          callerId: "test",
          fetchImpl: (async (input: RequestInfo | URL) => {
            urls.push(String(input))
            return new Response(JSON.stringify({ data: [{ id: "hermes-agent" }] }), { status: 200, headers: { "content-type": "application/json" } })
          }) as typeof fetch,
        },
        {
          env: { HERMES_API_BASE_URL: "http://127.0.0.1:9/v1", HERMES_API_KEY: "local-key", COMPUTE_FABRIC_DATA_DIR: dir },
          postJson: async (url) => {
            urls.push(url)
            return { ok: true, status: 200, body: { choices: [{ message: { content: "from-hermes" } }] } }
          },
        },
      )
      expect(result.ok).toBe(true)
      expect(result.text).toBe("from-hermes")
      expect(result.receipt.providerId).toBe("hermes-local")
      expect(result.receipt.locality).toBe("local")
      expect(urls).toEqual(["http://127.0.0.1:9/v1/models", "http://127.0.0.1:9/v1/chat/completions"])
      expect(JSON.stringify(result.receipt)).not.toContain("local-key")
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("policy hook", () => {
  afterEach(() => setPolicyHook(null))

  it("is plain data and the default allows local-first", () => {
    const decision = defaultPolicy({
      callerId: "test",
      action: "route",
      providerId: "ollama-local",
      model: "qwen",
      classification: "local-only",
      locality: "local",
    })
    expect(Object.keys(decision).sort()).toEqual(["reason", "verdict"])
    expect(decision.verdict).toBe("allow")
    expect(JSON.stringify(decision)).not.toMatch(/approval|token/i)
  })

  it("frozen denies every routed call, including a local model that would otherwise run", async () => {
    const seen: PolicyRequest[] = []
    setPolicyHook((request) => {
      seen.push(request)
      return { verdict: "frozen", reason: "operator freeze" }
    })
    const dir = mkdtempSync(path.join(tmpdir(), "frozen-"))
    setFabricDataDirForTests(dir)
    let posts = 0
    const hooks: ProbeHooks = {
      env: { COMPUTE_FABRIC_DATA_DIR: dir, OPENAI_API_KEY: "sk-test", RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc" },
      fetchJson: async () => ({ ok: true, status: 200, body: { models: [{ name: "qwen2.5:0.5b" }] }, latencyMs: 1 }),
      postJson: async () => {
        posts += 1
        return { ok: true, status: 200, body: { message: { content: "should-not-run" } } }
      },
    }
    try {
      const denied = await decideRoute({ privacy: "local-only", capability: "text", callerId: "ghostrelay" }, [present("qwen2.5:0.5b")], { ...runpodReady, configured: false, baseUrl: null, status: "not_configured" }, 5)
      expect(denied.outcome).toBe("policy_denied")
      expect(denied.chosenTarget).toBeNull()
      expect(denied.reason).toMatch(/frozen/)
      expect(denied).not.toHaveProperty("approvalToken")
      const request = seen[0]
      expect(Object.keys(request!).sort()).toEqual(["action", "callerId", "classification", "locality", "model", "providerId"])
      expect(JSON.parse(JSON.stringify(request))).toEqual(request)

      const executed = await executeRouted(
        { messages: [{ role: "user", content: "secret prompt" }], privacy: "remote-ok", capability: "text", callerId: "compute", model: "qwen2.5:0.5b" },
        hooks,
      )
      expect(executed.fetched).toBe(false)
      expect(executed.receipt.verdict).toBe("frozen")
      expect(executed.receipt.outcome).toBe("frozen")
      expect(executed.receipt.ttftMs).toBeNull()
      expect(executed.receipt.totalMs).toBeGreaterThanOrEqual(0)
      expect(JSON.stringify(executed.receipt)).not.toContain("secret prompt")
      expect(posts).toBe(0)
      expect(seen.length).toBeGreaterThanOrEqual(2)
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("needs-approval stops the call and does not mint a token", async () => {
    setPolicyHook(() => ({ verdict: "needs-approval", reason: "human gate" }))
    const dir = mkdtempSync(path.join(tmpdir(), "needs-"))
    setFabricDataDirForTests(dir)
    try {
      const result = await executeRouted(
        { messages: [{ role: "user", content: "hi" }], privacy: "local-only", callerId: "test" },
        {
          env: { COMPUTE_FABRIC_DATA_DIR: dir },
          fetchJson: async () => ({ ok: true, status: 200, body: { models: [{ name: "qwen2.5:0.5b" }] }, latencyMs: 1 }),
          postJson: async () => ({ ok: true, status: 200, body: { message: { content: "no" } } }),
        },
      )
      expect(result.fetched).toBe(false)
      expect(result.receipt.verdict).toBe("needs-approval")
      expect(result.receipt).not.toHaveProperty("token")
      expect(JSON.stringify(result.decision)).not.toMatch(/approvalToken|Bearer /)
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("policy hook fails closed", () => {
  afterEach(() => {
    setPolicyHook(null)
    setPolicyTimeoutMs(null)
  })

  async function deniedCall(dir: string) {
    let posts = 0
    const result = await executeRouted(
      { messages: [{ role: "user", content: "should-not-send" }], privacy: "local-only", capability: "text", callerId: "test" },
      {
        env: { COMPUTE_FABRIC_DATA_DIR: dir, OPENAI_API_KEY: "sk-should-not-be-used" },
        fetchJson: async () => ({ ok: true, status: 200, body: { models: [{ name: "qwen2.5:0.5b" }] }, latencyMs: 1 }),
        postJson: async () => {
          posts += 1
          return { ok: true, status: 200, body: { message: { content: "allowed" } } }
        },
      },
    )
    const receipts = listReceipts(10, { COMPUTE_FABRIC_DATA_DIR: dir })
    return { result, posts, receipts }
  }

  function withDir(run: (dir: string) => Promise<void>) {
    return async () => {
      const dir = mkdtempSync(path.join(tmpdir(), "fail-closed-"))
      setFabricDataDirForTests(dir)
      try {
        await run(dir)
      } finally {
        setFabricDataDirForTests(null)
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }

  it(
    "denies when the hook throws",
    withDir(async (dir) => {
      setPolicyHook(() => {
        throw new Error("boom")
      })
      const { result, posts, receipts } = await deniedCall(dir)
      expect(result.fetched).toBe(false)
      expect(result.ok).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.receipt.verdict).toBe("deny")
      expect(result.error).toMatch(/policy hook threw: boom/)
      expect(posts).toBe(0)
      expect(receipts.some((r) => r.outcome === "denied")).toBe(true)
      expect(JSON.stringify(result.receipt)).not.toContain("sk-should-not-be-used")
    }),
  )

  it(
    "denies when the hook rejects",
    withDir(async (dir) => {
      setPolicyHook(() => Promise.reject(new Error("nope")))
      const { result, posts } = await deniedCall(dir)
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.error).toMatch(/policy hook rejected: nope/)
      expect(posts).toBe(0)
    }),
  )

  it(
    "denies when the hook exceeds the timeout",
    withDir(async (dir) => {
      setPolicyTimeoutMs(40)
      setPolicyHook(() => new Promise(() => {}))
      const started = Date.now()
      const { result, posts } = await deniedCall(dir)
      expect(Date.now() - started).toBeLessThan(2000)
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.error).toMatch(/policy hook timed out after 40ms/)
      expect(posts).toBe(0)
    }),
  )

  it(
    "denies a malformed verdict",
    withDir(async (dir) => {
      setPolicyHook(() => ({ allowed: true }) as unknown as PolicyDecision)
      const { result, posts } = await deniedCall(dir)
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.receipt.verdict).toBe("deny")
      expect(result.error).toMatch(/malformed verdict/)
      expect(posts).toBe(0)
    }),
  )

  it(
    "denies an unknown verdict string",
    withDir(async (dir) => {
      setPolicyHook(() => ({ verdict: "permit", reason: "go" }) as unknown as PolicyDecision)
      const { result, posts } = await deniedCall(dir)
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.error).toMatch(/unknown verdict: permit/)
      expect(result.error).not.toBe("go")
      expect(posts).toBe(0)
    }),
  )

  it(
    "denies a null verdict",
    withDir(async (dir) => {
      setPolicyHook(() => null as unknown as PolicyDecision)
      const { result, posts } = await deniedCall(dir)
      expect(result.fetched).toBe(false)
      expect(result.receipt.outcome).toBe("denied")
      expect(result.error).toMatch(/policy hook returned null/)
      expect(posts).toBe(0)
    }),
  )
})

describe("adapters through fabric", () => {
  afterEach(() => setPolicyHook(null))

  it("records a receipt for a GhostRelay HTTP call and does not fall through to another provider", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "relay-http-"))
    setFabricDataDirForTests(dir)
    const urls: string[] = []
    try {
      const result = await ghostRelayHttpComplete(
        { provider: "groq", messages: [{ role: "user", content: "ping" }], privacy: "remote-ok", model: "test-model" },
        {
          env: { GROQ_API_KEY: "secret-groq-key", OPENAI_API_KEY: "secret-openai-key", COMPUTE_FABRIC_DATA_DIR: dir },
          postJson: async (url) => {
            urls.push(url)
            return { ok: true, status: 200, body: { choices: [{ message: { content: "ok" } }] } }
          },
        },
      )
      expect(result.status).toBe("completed")
      expect(urls).toEqual(["https://api.groq.com/openai/v1/chat/completions"])
      const receipts = listReceipts(10, { COMPUTE_FABRIC_DATA_DIR: dir })
      expect(receipts).toHaveLength(1)
      expect(receipts[0]?.providerId).toBe("groq")
      expect(receipts[0]?.verdict).toBe("allow")
      expect(receipts[0]?.ttftMs).toBeNull()
      expect(typeof receipts[0]?.totalMs).toBe("number")
      expect(JSON.stringify(receipts[0])).not.toContain("secret-")
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("does not send a local compute chat to RunPod when the endpoint is configured", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "compute-local-"))
    setFabricDataDirForTests(dir)
    let posts = 0
    try {
      const result = await routeChat(
        { messages: [{ role: "user", content: "hi" }] },
        {
          env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc", RUNPOD_API_KEY: "secret-runpod", COMPUTE_FABRIC_DATA_DIR: dir },
          fetchJson: async () => ({ ok: false, status: null, body: null, latencyMs: 1, error: "connection refused" }),
          postJson: async () => {
            posts += 1
            return { ok: true, status: 200, body: { choices: [{ message: { content: "paid" } }] } }
          },
        },
      )
      expect(result.ok).toBe(false)
      expect(posts).toBe(0)
      expect(result.backendId).not.toBe("runpod")
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("no silent remote fallback", () => {
  const env0 = { ...process.env }
  afterEach(() => {
    setPolicyHook(null)
    process.env = { ...env0 }
  })

  it("keeps auto on Ollama when a paid key is also set", async () => {
    const urls: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      if (url.includes("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "qwen2.5:0.5b" }] }), { status: 200 })
      if (url.includes("/api/chat")) return new Response(JSON.stringify({ message: { content: "local" } }), { status: 200 })
      return new Response(JSON.stringify({ choices: [{ message: { content: "paid" } }] }), { status: 200 })
    }) as typeof fetch
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434"
    process.env.XAI_API_KEY = "test-xai-key"
    process.env.OPENAI_API_KEY = "test-openai-key"
    try {
      const result = await chat({ provider: "auto", messages: [{ role: "user", content: "ping" }] })
      expect(result.ok).toBe(true)
      expect(result.provider).toBe("ollama")
      expect(result.text).toBe("local")
      expect(urls.some((u) => u.includes("api.x.ai") || u.includes("api.openai.com"))).toBe(false)
    } finally {
      globalThis.fetch = real
    }
  })

  it("does not switch bills when the named provider fails", async () => {
    const urls: string[] = []
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      urls.push(url)
      return new Response("no", { status: 503 })
    }) as typeof fetch
    process.env.XAI_API_KEY = "test-xai-key"
    process.env.OPENAI_API_KEY = "test-openai-key"
    try {
      const result = await chat({ provider: "xai", strictProvider: true, model: "grok-test", messages: [{ role: "user", content: "ping" }] })
      expect(result.ok).toBe(false)
      expect(result.provider).toBe("xai")
      expect(urls).toEqual(["https://api.x.ai/v1/chat/completions"])
    } finally {
      globalThis.fetch = real
    }
  })
})

describe("measured latency", () => {
  afterEach(() => setPolicyHook(null))

  it("records time to first token only from the stream", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ttft-"))
    setFabricDataDirForTests(dir)
    const line = JSON.stringify({ message: { content: "Hi" }, done: false }) + "\n"
    try {
      const result = await executeRouted(
        {
          messages: [{ role: "user", content: "ping" }],
          privacy: "local-only",
          capability: "text",
          callerId: "test",
          stream: true,
          fetchImpl: (async () => new Response(ndjson([line], 40), { status: 200 })) as typeof fetch,
        },
        {
          env: { COMPUTE_FABRIC_DATA_DIR: dir },
          fetchJson: async () => ({ ok: true, status: 200, body: { models: [{ name: "qwen2.5:0.5b" }] }, latencyMs: 1 }),
        },
      )
      expect(result.ok).toBe(true)
      expect(result.text).toBe("Hi")
      expect(result.receipt.ttftMs).not.toBeNull()
      expect(result.receipt.ttftMs!).toBeGreaterThanOrEqual(30)
      expect(result.receipt.totalMs).toBeGreaterThanOrEqual(result.receipt.ttftMs!)
      const again = await executeRouted(
        {
          messages: [{ role: "user", content: "ping" }],
          privacy: "local-only",
          stream: false,
          callerId: "test",
        },
        {
          env: { COMPUTE_FABRIC_DATA_DIR: dir },
          fetchJson: async () => ({ ok: true, status: 200, body: { models: [{ name: "qwen2.5:0.5b" }] }, latencyMs: 1 }),
          postJson: async () => ({ ok: true, status: 200, body: { message: { content: "plain" } } }),
        },
      )
      expect(again.receipt.ttftMs).toBeNull()
      expect(again.receipt.totalMs).toBeGreaterThanOrEqual(0)
    } finally {
      setFabricDataDirForTests(null)
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("installed count matches the probe", () => {
  it("counts probe tags, not catalog rows", () => {
    const registry = loadRegistry()
    const tags = ["huihui_ai/qwen3-abliterated:14b", "nomic-embed-text:latest", "only-on-disk:7b"]
    const fed = modelsFedByRegistry(registry, { reachable: true, tags })
    const installed = fed.filter((m) => m.presence === "present")
    expect(installed).toHaveLength(tags.length)
    expect(installed.map((m) => m.name).sort()).toEqual([...tags].sort())
    expect(registry.models.length).toBeGreaterThan(tags.length)
    const absent = registry.models.find((m) => m.ollamaTag && !tags.some((tag) => tagsMatch(tag, m.ollamaTag as string)))
    expect(absent?.ollamaTag).toBeTruthy()
    expect(fed.find((m) => m.name === absent?.ollamaTag)?.presence).toBe("not_installed")

    const duped = modelsFedByRegistry({ models: [] }, { reachable: true, tags: ["nomic-embed-text", "nomic-embed-text:latest"] })
    expect(duped.filter((m) => m.presence === "present")).toHaveLength(1)

    const down = modelsFedByRegistry(registry, { reachable: false, tags })
    expect(down.filter((m) => m.presence === "present")).toHaveLength(0)

    const nodeTags = ["m1:1", "m2:2", "m3:3", "m4:4", "m5:5", "m6:6", "nomic-embed-text"]
    const models = modelListFromNodes(
      [
        {
          id: LOCAL_NODE_ID,
          label: "local",
          role: "local_probe",
          declaredHardware: { machine: "test" },
          reachability: "probed",
          reachabilityNote: "probed",
          probedAt: 1,
          capability: {
            cpu: { source: "procfs", modelName: "t", architecture: "x", logicalCpus: 1, hypervisor: null },
            ram: { source: "procfs", memTotalBytes: 1, memAvailableBytes: 1 },
            gpu: { source: "unavailable", present: false, devices: [], error: null },
            osPrettyName: null,
            hostname: "t",
            runtimes: [
              {
                runtime: "ollama",
                baseUrl: "http://127.0.0.1:11434",
                reachable: true,
                latencyMs: 1,
                models: nodeTags,
                error: null,
                probedAt: 1,
                urlSource: "test",
              },
            ],
          },
          maturity: "TESTED",
        },
      ],
      process.env,
    )
    expect(models.filter((m) => m.presence === "present")).toHaveLength(nodeTags.length)
    expect(models.filter((m) => m.presence === "present").length).toBeLessThan(registry.models.length)
  })
})
