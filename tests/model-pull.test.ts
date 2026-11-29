/**
 * Click-to-pull: registry-only names, confirm, policy hook, one pull, digest.
 * Ollama HTTP is stubbed. The implementation posts JSON and does not spawn a shell.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  __resetPullLockForTests,
  findRegistryModel,
  pullInProgress,
  pullRegisteredModel,
  pullSizeLabel,
  safePullError,
  setModelPullPolicyTimeoutMs,
  vramOffloadWarning,
} from "@/lib/compute-fabric/pull"
import { setPolicyHook } from "@/lib/compute-fabric/policy"
import { listReceipts } from "@/lib/compute-fabric/route-log"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { loadRegistry } from "@/lib/models/registry"
import { loadCatalog } from "@/lib/companion-ai/model-catalog"
import { authedRequest } from "./helpers/hub-auth"

const TAG = "llama2-uncensored:7b"
const env0 = { ...process.env }

afterEach(() => {
  setPolicyHook(null)
  __resetPullLockForTests()
  setFabricDataDirForTests(null)
  process.env = { ...env0 }
})

function dirEnv() {
  const dir = mkdtempSync(path.join(tmpdir(), "pull-"))
  setFabricDataDirForTests(dir)
  return { dir, env: { OLLAMA_HOST: "127.0.0.1:9", COMPUTE_FABRIC_DATA_DIR: dir } }
}

describe("registry tags for the operator pull list", () => {
  const wanted = [
    "huihui_ai/deepseek-r1-abliterated:14b",
    "huihui_ai/gemma-4-abliterated:12b",
    "huihui_ai/gemma-4-abliterated:12b-qat",
    "huihui_ai/gemma-4-abliterated:26b",
    "huihui_ai/gpt-oss-abliterated:20b",
    "llama2-uncensored:7b",
    "dolphin-mistral:7b",
    "dolphin-mixtral:8x7b",
    "dolphin-phi:2.7b",
    "huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q4_K_M",
    "huihui_ai/qwen3-coder-abliterated:30b-a3b-instruct-q3_K_M",
    "huihui_ai/qwen3.5-abliterated:9b",
    "huihui_ai/qwen3.5-abliterated:9b-q8_0",
    "huihui_ai/qwen3.5-abliterated:9b-OmniCoder",
    "huihui_ai/Qwen3.6-abliterated:35b-a3b",
    "huihui_ai/Qwen3.8-abliterated:27b-q3_K",
    "huihui_ai/Qwen3.8-abliterated:27b",
  ]
  it("keeps the five new tags unverified with no invented size or context", () => {
    const reg = loadRegistry()
    expect(reg.hardware.vramGB).toBe(16)
    const added = [
      "huihui_ai/gemma-4-abliterated:12b-qat",
      "llama2-uncensored:7b",
      "dolphin-mistral:7b",
      "dolphin-phi:2.7b",
      "huihui_ai/qwen3.5-abliterated:9b-q8_0",
    ]
    for (const tag of wanted) expect(findRegistryModel(tag)?.ollamaTag).toBeTruthy()
    for (const tag of added) {
      const row = reg.models.find((m) => m.ollamaTag === tag)
      expect(row?.source).toBe("unverified")
      expect(row?.approxSizeGB).toBeNull()
      expect(row?.contextTokens).toBeNull()
      expect(row?.supportsThinking).toBe("UNVERIFIED")
      expect(row?.supportsTools).toBe("UNVERIFIED")
      expect(row?.heimdall).toBeUndefined()
      expect(row?.recommended).not.toBe(true)
    }
    const catalog = loadCatalog()
    for (const tag of added) {
      const row = catalog.find((e) => e.tag === tag)
      expect(row?.tag).toBe(tag)
      expect(row?.sizeGB ?? null).toBeNull()
    }
    expect(pullSizeLabel(null)).toBe("size unknown")
    expect(vramOffloadWarning(null, 16)).toBeNull()
    expect(vramOffloadWarning(18, 16)).toMatch(/CPU/)
    expect(vramOffloadWarning(9, 16)).toBeNull()
  })
})

describe("model pull", () => {
  it("rejects a name that is not in the registry and does not call Ollama", async () => {
    const { env } = dirEnv()
    let calls = 0
    const result = await pullRegisteredModel({
      tag: "not-in-registry:99b",
      confirm: true,
      env,
      fetchImpl: (async () => {
        calls += 1
        return new Response("no")
      }) as typeof fetch,
    })
    expect(result.status).toBe(400)
    expect(result.error).toMatch(/not in the compute-fabric registry/)
    expect(calls).toBe(0)
  })

  it("does not start a pull until confirm is explicit", async () => {
    const { env } = dirEnv()
    let calls = 0
    const result = await pullRegisteredModel({
      tag: TAG,
      confirm: false,
      env,
      fetchImpl: (async () => {
        calls += 1
        return new Response("no")
      }) as typeof fetch,
    })
    expect(result.status).toBe(400)
    expect(result.error).toMatch(/confirm/)
    expect(calls).toBe(0)
  })

  it("policy deny blocks the pull", async () => {
    const { dir, env } = dirEnv()
    setPolicyHook(() => ({ verdict: "deny", reason: "no pulls" }))
    let calls = 0
    const result = await pullRegisteredModel({
      tag: TAG,
      confirm: true,
      env,
      fetchImpl: (async () => {
        calls += 1
        return new Response("no")
      }) as typeof fetch,
    })
    expect(result.ok).toBe(false)
    expect(result.outcome).toBe("policy_denied")
    expect(result.error).toMatch(/no pulls/)
    expect(calls).toBe(0)
    expect(listReceipts(10, { COMPUTE_FABRIC_DATA_DIR: dir }).some((r) => r.outcome === "policy_denied" && r.model === TAG)).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("policy timeout blocks the pull", async () => {
    const { dir, env } = dirEnv()
    setModelPullPolicyTimeoutMs(40)
    setPolicyHook(() => new Promise(() => {}) as Promise<never>)
    let calls = 0
    const result = await pullRegisteredModel({
      tag: TAG,
      confirm: true,
      env,
      fetchImpl: (async () => {
        calls += 1
        return new Response("no")
      }) as typeof fetch,
    })
    expect(result.outcome).toBe("denied")
    expect(result.error).toMatch(/timed out after 40ms/)
    expect(calls).toBe(0)
    expect(listReceipts(10, { COMPUTE_FABRIC_DATA_DIR: dir })[0]?.outcome).toBe("denied")
    rmSync(dir, { recursive: true, force: true })
  })

  it("a stubbed pull records the digest and the re-probe marks the tag installed", async () => {
    const { dir, env } = dirEnv()
    const seen: { url: string; body: string }[] = []
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      seen.push({ url, body: typeof init?.body === "string" ? init.body : "" })
      if (url.endsWith("/api/pull")) {
        expect(init?.method).toBe("POST")
        expect(JSON.parse(String(init?.body))).toEqual({ model: TAG, stream: true })
        const lines = [
          { status: "pulling manifest" },
          { status: "downloading", completed: 4, total: 10, digest: "sha256:layer" },
          { status: "success", digest: "sha256:abc" },
        ]
        return new Response(lines.map((l) => JSON.stringify(l)).join("\n") + "\n", { status: 200 })
      }
      if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: TAG }] }), { status: 200 })
      throw new Error(url)
    }) as typeof fetch
    const result = await pullRegisteredModel({ tag: TAG, confirm: true, env, fetchImpl })
    expect(result.ok).toBe(true)
    expect(result.installed).toBe(true)
    expect(result.digest).toBe("sha256:abc")
    expect(result.sizeLabel).toBe("size unknown")
    const receipt = listReceipts(10, { COMPUTE_FABRIC_DATA_DIR: dir }).find((r) => r.outcome === "completed")
    expect(receipt?.digest).toBe("sha256:abc")
    expect(receipt?.model).toBe(TAG)
    expect(seen.map((s) => s.url).every((u) => u.startsWith("http://127.0.0.1:9/"))).toBe(true)
    rmSync(dir, { recursive: true, force: true })
  })

  it("surfaces Ollama's error without a stack frame", async () => {
    const { env } = dirEnv()
    const raw = "pull model manifest: file does not exist\n    at Module._compile (node:internal/modules/cjs/loader:1:1)"
    expect(safePullError(raw)).toBe("Ollama pull failed: pull model manifest: file does not exist")
    expect(safePullError(raw)).not.toMatch(/node:internal/)
    const result = await pullRegisteredModel({
      tag: TAG,
      confirm: true,
      env,
      fetchImpl: (async () => new Response(JSON.stringify({ error: "pull model manifest: file does not exist" }) + "\n", { status: 404 })) as typeof fetch,
    })
    expect(result.ok).toBe(false)
    expect(result.installed).toBe(false)
    expect(result.error).toBe("Ollama pull failed: pull model manifest: file does not exist")
  })

  it("refuses a second pull while one is running", async () => {
    const { env } = dirEnv()
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => {
      release = r
    })
    let pulls = 0
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/pull")) {
        pulls += 1
        await gate
        return new Response(JSON.stringify({ status: "success", digest: "sha256:abc" }) + "\n", { status: 200 })
      }
      if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: TAG }] }), { status: 200 })
      throw new Error(url)
    }) as typeof fetch
    const first = pullRegisteredModel({ tag: TAG, confirm: true, env, fetchImpl })
    await new Promise((r) => setTimeout(r, 30))
    expect(pullInProgress()).toBe(TAG)
    const second = await pullRegisteredModel({ tag: TAG, confirm: true, env, fetchImpl })
    expect(second.status).toBe(409)
    expect(second.error).toMatch(/already running/)
    expect(pulls).toBe(1)
    release()
    const done = await first
    expect(done.installed).toBe(true)
  })

  it("does not invoke a shell; the tag is JSON to /api/pull", async () => {
    const src = readFileSync(path.join(process.cwd(), "lib/compute-fabric/pull.ts"), "utf8")
    const route = readFileSync(path.join(process.cwd(), "app/api/models/pull/route.ts"), "utf8")
    expect(src).not.toMatch(/child_process|execFile|spawn\(|\bexec\(/)
    expect(route).not.toMatch(/child_process|execFile|spawn\(|\bexec\(/)
    const { env } = dirEnv()
    let posted: { method?: string; body?: string } = {}
    await pullRegisteredModel({
      tag: TAG,
      confirm: true,
      env,
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/api/pull")) {
          posted = { method: init?.method, body: String(init?.body ?? "") }
          expect(posted.body).not.toMatch(/[;&|`$]/)
          return new Response(JSON.stringify({ status: "success", digest: "sha256:abc" }) + "\n", { status: 200 })
        }
        return new Response(JSON.stringify({ models: [{ name: TAG }] }), { status: 200 })
      }) as typeof fetch,
    })
    expect(posted.method).toBe("POST")
    expect(JSON.parse(posted.body || "{}")).toEqual({ model: TAG, stream: true })
  })
})

describe("POST /api/models/pull", () => {
  it("returns 401 when a token is configured and the caller does not send it", async () => {
    process.env.HUB_API_TOKEN = "test-hub-token-0123456789abcdef0123456789"
    const { POST } = await import("@/app/api/models/pull/route")
    const res = await POST(new Request("http://127.0.0.1/api/models/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag: TAG, confirm: true }) }))
    expect(res.status).toBe(401)
  })

  it("refuses open lab with no token, and a valid hub token still pulls", async () => {
    delete process.env.HUB_API_TOKEN
    delete process.env.OPERATOR_API_TOKEN
    delete process.env.HEIMDALL_API_KEY
    delete process.env.SECURE_MODE
    process.env.HUB_OPEN_LAB = "1"
    process.env.OLLAMA_HOST = "127.0.0.1:9"
    const { POST } = await import("@/app/api/models/pull/route")
    const orig = globalThis.fetch
    let fetches = 0
    globalThis.fetch = (async () => {
      fetches += 1
      throw new Error("pull must not start")
    }) as typeof fetch
    try {
      const open = await POST(new Request("http://127.0.0.1/api/models/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag: TAG, confirm: true }) }))
      expect(open.status).toBe(403)
      expect(((await open.json()) as { error: string }).error).toBe("forbidden_secure_mode")
      expect(fetches).toBe(0)
    } finally {
      globalThis.fetch = orig
    }

    const { dir } = dirEnv()
    process.env.HUB_API_TOKEN = "test-hub-token-0123456789abcdef0123456789"
    process.env.HUB_OPEN_LAB = "1"
    process.env.OLLAMA_HOST = "127.0.0.1:9"
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith("/api/pull")) return new Response(JSON.stringify({ status: "success", digest: "sha256:lab" }) + "\n", { status: 200 })
      if (url.endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: TAG }] }), { status: 200 })
      throw new Error(url)
    }) as typeof fetch
    try {
      const res = await POST(authedRequest("http://127.0.0.1/api/models/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag: TAG, confirm: true }) }))
      expect(res.status).toBe(200)
      const body = (await res.json()) as { ok: boolean; installed: boolean; digest: string | null }
      expect(body.ok).toBe(true)
      expect(body.installed).toBe(true)
      expect(body.digest).toBe("sha256:lab")
    } finally {
      globalThis.fetch = orig
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("returns 400 for a name that is not in the registry", async () => {
    const { POST } = await import("@/app/api/models/pull/route")
    const res = await POST(authedRequest("http://127.0.0.1/api/models/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag: "nope:1b", confirm: true }) }))
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: string }
    expect(body.error).toMatch(/not in the compute-fabric registry/)
  })
})
