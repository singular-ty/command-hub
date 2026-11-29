import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { LOCAL_NODE_ID } from "@/lib/compute-fabric/nodes"
import { decideRoute, pickLocalModel, routeAndLog } from "@/lib/compute-fabric/policy"
import { listRoutes } from "@/lib/compute-fabric/route-log"
import { runPodChat, runPodStatus } from "@/lib/compute-fabric/runpod"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import type { ModelRecord, RunPodAdapterStatus } from "@/lib/compute-fabric/types"

function present(name: string, extra: Partial<ModelRecord> = {}): ModelRecord {
  return {
    id: `present:${LOCAL_NODE_ID}:ollama:${name}`,
    name,
    capabilities: name.includes("embed") ? ["embedding"] : ["text"],
    presence: "present",
    available: true,
    runtime: "ollama",
    nodeId: LOCAL_NODE_ID,
    baseUrl: "http://127.0.0.1:11434",
    source: "probed",
    ...extra,
  }
}

const localModels: ModelRecord[] = [present("qwen2.5:0.5b"), present("nomic-embed-text:latest")]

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

const runpodMissing: RunPodAdapterStatus = {
  configured: false,
  status: "not_configured",
  endpointSet: false,
  apiKeyPresent: false,
  endpointEnv: null,
  apiKeyEnv: null,
  baseUrl: null,
  note: "not configured",
}

describe("RunPod adapter", () => {
  it("reports not_configured when no endpoint env is set and does not send a request", async () => {
    let called = 0
    const status = runPodStatus({ env: {} })
    expect(status.configured).toBe(false)
    expect(status.status).toBe("not_configured")
    expect(status.baseUrl).toBeNull()
    expect(status.note).toMatch(/not configured/i)
    expect(status.note).toMatch(/Multi-account RunPod chaining is not implemented/)

    const result = await runPodChat(
      { messages: [{ role: "user", content: "hi" }] },
      {
        env: {},
        postJson: async () => {
          called += 1
          return { ok: true, status: 200, body: {} }
        },
      },
    )
    expect(result.status).toBe("not_configured")
    expect(result.ok).toBe(false)
    expect(called).toBe(0)
  })

  it("is a single-account HTTP client against the user-supplied endpoint", async () => {
    let captured: { url: string; headers: Record<string, string>; body: unknown } | undefined
    const status = runPodStatus({
      env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc/", RUNPOD_API_KEY: "secret-test-key" },
    })
    expect(status.configured).toBe(true)
    expect(status.status).toBe("ready")
    expect(status.endpointEnv).toBe("RUNPOD_ENDPOINT")
    expect(status.apiKeyPresent).toBe(true)
    expect(status.baseUrl).toBe("https://api.example-runpod.test/v2/abc")
    expect(JSON.stringify(status)).not.toContain("secret-test-key")

    const result = await runPodChat(
      { messages: [{ role: "user", content: "hello" }], model: "mixtral" },
      {
        env: { RUNPOD_ENDPOINT: "https://api.example-runpod.test/v2/abc/", RUNPOD_API_KEY: "secret-test-key" },
        postJson: async (url, headers, body) => {
          captured = { url, headers, body }
          return {
            ok: true,
            status: 200,
            body: { model: "mixtral", choices: [{ message: { content: "ok" } }] },
          }
        },
      },
    )
    expect(result.ok).toBe(true)
    expect(result.status).toBe("complete")
    expect(result.text).toBe("ok")
    expect(captured?.url).toBe("https://api.example-runpod.test/v2/abc/v1/chat/completions")
    expect(captured?.headers.authorization).toBe("Bearer secret-test-key")
    expect((captured?.body as { model: string }).model).toBe("mixtral")
  })

  it("omits the Authorization header when the key is unset, and never returns the key", async () => {
    let headers: Record<string, string> | null = null
    const status = runPodStatus({ env: { RUNPOD_ENDPOINT_URL: "https://api.example-runpod.test" } })
    expect(status.apiKeyPresent).toBe(false)
    expect(status.configured).toBe(true)
    await runPodChat(
      { messages: [{ role: "user", content: "x" }] },
      {
        env: { RUNPOD_ENDPOINT_URL: "https://api.example-runpod.test" },
        postJson: async (_url, h) => {
          headers = h
          return { ok: true, status: 200, body: { choices: [{ message: { content: "y" } }] } }
        },
      },
    )
    expect(headers).not.toBeNull()
    expect(headers!).not.toHaveProperty("authorization")
    expect(Object.values(headers!)).not.toContain("secret-test-key")
  })
})

describe("local-first route policy", () => {
  it("routes local-only to a present local model and never to RunPod", async () => {
    const d = await decideRoute({ privacy: "local-only", capability: "text" }, localModels, runpodReady, 10)
    expect(d.outcome).toBe("routed_local")
    expect(d.allowedRemote).toBe(false)
    expect(d.chosenTarget).toEqual({
      nodeId: LOCAL_NODE_ID,
      runtime: "ollama",
      baseUrl: "http://127.0.0.1:11434",
      model: "qwen2.5:0.5b",
    })
    expect(d.reason).toMatch(/local-first/)
  })

  it("prefers a text-primary model over a vision model for text routes", async () => {
    const moon = present("moondream2:latest", { capabilities: ["vision", "text"] })
    const qwen = present("qwen2.5:0.5b")
    expect(pickLocalModel([moon, qwen], "text")?.name).toBe("qwen2.5:0.5b")
    expect(pickLocalModel([moon], "text")?.name).toBe("moondream2:latest")
    expect(pickLocalModel([moon, qwen], "text", "moondream2")?.name).toBe("moondream2:latest")
    expect(pickLocalModel([moon, qwen], "vision")?.name).toBe("moondream2:latest")
    const d = await decideRoute({ privacy: "local-only", capability: "text" }, [moon, qwen], runpodReady, 10)
    expect(d.chosenTarget?.model).toBe("qwen2.5:0.5b")
  })

  it("honours a local model preference", async () => {
    const models = [present("qwen2.5:0.5b"), present("phi-2")]
    const picked = pickLocalModel(models, "text", "phi-2")
    expect(picked?.name).toBe("phi-2")
    const d = await decideRoute({ privacy: "local-only", modelPreference: "phi-2" }, models, runpodMissing, 11)
    expect(d.chosenTarget?.model).toBe("phi-2")
  })

  it("denies local-only when no local model can serve the request", async () => {
    const d = await decideRoute({ privacy: "local-only", capability: "vision" }, localModels, runpodReady, 12)
    expect(d.outcome).toBe("policy_denied")
    expect(d.chosenTarget).toBeNull()
    expect(d.reason).toMatch(/local-only/)
  })

  it("stays local-first even when remote is allowed and RunPod is configured", async () => {
    const d = await decideRoute({ privacy: "remote-ok", capability: "text" }, localModels, runpodReady, 13)
    expect(d.outcome).toBe("routed_local")
    expect(d.allowedRemote).toBe(true)
    expect(d.chosenTarget?.nodeId).toBe(LOCAL_NODE_ID)
  })

  it("attaches the configured RunPod endpoint only when remote is allowed and no local model fits", async () => {
    const d = await decideRoute({ privacy: "remote-ok", capability: "vision", modelPreference: "llava" }, localModels, runpodReady, 14)
    expect(d.outcome).toBe("routed_remote")
    expect(d.chosenTarget).toEqual({
      nodeId: "runpod-primary",
      runtime: "runpod",
      baseUrl: runpodReady.baseUrl,
      model: "llava",
    })
    expect(d.reason).toMatch(/remote-ok/)
  })

  it("returns not_configured when remote is allowed but no RunPod endpoint is set", async () => {
    const d = await decideRoute({ privacy: "remote-ok", capability: "vision" }, localModels, runpodMissing, 15)
    expect(d.outcome).toBe("not_configured")
    expect(d.chosenTarget).toBeNull()
    expect(d.reason).toMatch(/not_configured/)
  })
})

describe("route log", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fabric-routes-"))
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("records the chosen target and reason, without prompt text", async () => {
    const env = { COMPUTE_FABRIC_DATA_DIR: dir }
    const decision = await routeAndLog(
      { privacy: "local-only", capability: "text", requestId: "req-1" },
      localModels,
      runpodMissing,
      20,
      env,
    )
    const listed = listRoutes(10, env)
    expect(listed).toHaveLength(1)
    expect(listed[0]).toEqual(decision)
    expect(listed[0].requestId).toBe("req-1")
    expect(listed[0].chosenTarget?.model).toBe("qwen2.5:0.5b")
    expect(listed[0].reason).toMatch(/local-first/)
    const raw = readFileSync(path.join(dir, "route-log.jsonl"), "utf8")
    expect(raw).not.toMatch(/this would be a secret prompt/)
    expect(JSON.parse(raw)).toEqual(decision)
  })
})
