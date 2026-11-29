/**
 * Local model registry: validation, :latest tag match, and live Ollama status.
 * The HTTP call is the only thing replaced. The catalog itself is the shipped registry.json.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { loadModelRegistry } from "@/lib/echonexus/registry"
import { parseYamlLite } from "@/lib/echonexus/yaml-lite"
import {
  getInstalledStatus,
  loadRegistry,
  normalizeOllamaTag,
  resolveOllamaHost,
  tagsMatch,
  validateRegistry,
} from "@/lib/models/registry"
import { authedRequest } from "./helpers/hub-auth"

const env0 = { ...process.env }

afterEach(() => {
  process.env = { ...env0 }
})

describe("registry catalog", () => {
  it("loads, keeps Heimdall on the JSON, and does not require the YAML file", () => {
    const reg = loadRegistry()
    expect(reg.defaultLocal).toBe("huihui_ai/qwen3-abliterated:14b")
    expect(reg.models.filter((m) => m.source === "t1350u-historical")).toHaveLength(20)
    expect(reg.models.filter((m) => m.recommended)).toHaveLength(1)
    const recommended = reg.models.find((m) => m.recommended)
    expect(recommended?.ollamaTag).toBe("huihui_ai/Qwen3.8-abliterated:27b")
    expect(reg.recommendation.primary.pull).toBe("ollama pull huihui_ai/Qwen3.8-abliterated:27b")
    expect(reg.recommendation.primary.why).toMatch(/90\.1 tok\/s/)
    expect(reg.recommendation.primary.why).toMatch(/does not fit in 16GB VRAM/)
    const byTag = new Map(reg.models.filter((m) => m.ollamaTag).map((m) => [m.ollamaTag as string, m]))
    const measuredAt = "2026-11-29T11:10:00-08:00/2026-11-29T11:14:00-08:00"
    const observed = { measuredAt, host: "G18" as const, evidence: "OBSERVED@G18" as const, ctx: 4096 }
    expect(byTag.get("huihui_ai/qwen3-abliterated:14b")?.measured).toMatchObject({ ...observed, gpuPercent: 100, tokPerSec: 61.4, ttftMs: 26 })
    expect(byTag.get("huihui_ai/qwen3-abliterated:14b")?.notes).toMatch(/stalled at 20 s/)
    expect(byTag.get("huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M")?.measured).toMatchObject({ ...observed, gpuPercent: 76, tokPerSec: 90.1, ttftMs: 23 })
    expect(byTag.get("huihui_ai/mistral-small-abliterated:24b")?.measured).toMatchObject({ ...observed, gpuPercent: 95, tokPerSec: 31.8, ttftMs: 41 })
    expect(byTag.get("mistral-small3.2:24b")?.measured).toMatchObject({ ...observed, gpuPercent: 87, tokPerSec: 21, ttftMs: 60 })
    expect(byTag.get("qwen3.8:27b")?.measured).toMatchObject({ gpuPercent: 76, tokPerSec: null, ttftMs: null, ctx: null, host: "G18", evidence: "OBSERVED@G18" })
    expect(reg.models.filter((m) => m.measured).map((m) => m.ollamaTag).sort()).toEqual([
      "huihui_ai/mistral-small-abliterated:24b",
      "huihui_ai/qwen3-abliterated:14b",
      "huihui_ai/qwen3-abliterated:30b-a3b-instruct-2507-q4_K_M",
      "mistral-small3.2:24b",
      "qwen3.8:27b",
    ])
    for (const tag of ["huihui_ai/mistral-small-abliterated:24b", "mistral-small3.2:24b"]) {
      expect(byTag.get(tag)?.supportsThinking).toBe(false)
      expect(byTag.get(tag)?.notes).toMatch(/\/reasoning none/)
    }
    const vision = reg.models.find((m) => m.id === "g18-mistral-small32-24b")
    expect(vision?.supportsThinking).toBe(false)
    expect(vision?.badges).not.toContain("thinking")
    expect(vision?.notes).toMatch(/does not support thinking/)
    const qwen38 = reg.models.find((m) => m.id === "g18-qwen38-27b")
    expect(qwen38?.ollamaTag).toBe("qwen3.8:27b")
    expect(qwen38?.vramFit).toBe("offload")
    expect(qwen38?.approxSizeGB).toBe(18)
    const coder = reg.models.find((m) => m.id === "qwen3-coder-abliterated-30b-q4")
    expect(coder?.supportsTools).toBe("UNVERIFIED")
    expect(coder?.badges).toEqual([])
    const gemma26 = reg.models.find((m) => m.id === "gemma4-abliterated-26b")
    expect(gemma26?.params).toBe("25.8B")
    expect(gemma26?.notes).toMatch(/not recorded as fact/)
    expect(reg.ollamaEnv.docOnly).toBe(true)
    expect(reg.clients[0]?.name).toBe("Hermes Agent")

    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "enx-empty-"))
    const echo = loadModelRegistry({ ...process.env, ECHONEXUS_CONFIG_DIR: empty })
    expect(echo.default_local).toBe(reg.defaultLocal)
    expect(echo.historical_roster).toHaveLength(20)
    expect(echo.models.map((m) => m.name)).toEqual(reg.models.filter((m) => m.heimdall).map((m) => m.ollamaTag))
    expect(echo.roles.CHAT.prefer[0]).toBe("huihui_ai/qwen3-abliterated:14b")
    expect(echo.roles.EMBED.prefer).toEqual(["nomic-embed-text:latest"])

    const yaml = parseYamlLite(fs.readFileSync(path.join(process.cwd(), "config", "echonexus", "MODEL_REGISTRY.yaml"), "utf8")) as {
      default_local: string
      models: Array<{ name: string }>
    }
    expect(yaml.default_local).toBe(reg.defaultLocal)
    expect(yaml.models.map((m) => m.name)).toEqual(echo.models.map((m) => m.name))
  })

  it("rejects a catalog that marks two models recommended", () => {
    const reg = loadRegistry()
    const broken = structuredClone(reg)
    broken.models[0].recommended = true
    expect(() => validateRegistry(broken)).toThrow(/exactly one/)
  })
})

describe("ollama tag match", () => {
  it("treats :latest as the same tag and nothing else", () => {
    expect(normalizeOllamaTag("nomic-embed-text:latest")).toBe("nomic-embed-text")
    expect(tagsMatch("nomic-embed-text", "nomic-embed-text:latest")).toBe(true)
    expect(tagsMatch("nomic-embed-text:latest", "nomic-embed-text")).toBe(true)
    expect(tagsMatch("huihui_ai/qwen3-abliterated:14b", "huihui_ai/qwen3-abliterated:14b")).toBe(true)
    expect(tagsMatch("mistral:7b", "mistral:latest")).toBe(false)
    expect(tagsMatch("mistral:7b", "mistral")).toBe(false)
    expect(tagsMatch("Qwen3.8-abliterated:27b", "qwen3.8-abliterated:27b")).toBe(false)
    expect(tagsMatch("", "llama2:7b")).toBe(false)
  })

  it("resolves OLLAMA_HOST with or without a scheme, then the hub base URL", () => {
    expect(resolveOllamaHost({ OLLAMA_HOST: "127.0.0.1:11434" })).toBe("http://127.0.0.1:11434")
    expect(resolveOllamaHost({ OLLAMA_HOST: "http://10.0.0.8:11434/" })).toBe("http://10.0.0.8:11434")
    expect(resolveOllamaHost({ OLLAMA_BASE_URL: "http://127.0.0.1:11435" })).toBe("http://127.0.0.1:11435")
    expect(resolveOllamaHost({})).toBe("http://127.0.0.1:11434")
  })
})

function tagsResponse(names: string[], status = 200): Response {
  return new Response(JSON.stringify({ models: names.map((name) => ({ name })) }), { status, headers: { "content-type": "application/json" } })
}

describe("getInstalledStatus", () => {
  it("matches live tags and does not mark a model installed when Ollama is down", async () => {
    const up = await getInstalledStatus({
      fetchImpl: async (input) => {
        expect(String(input)).toBe("http://127.0.0.1:11434/api/tags")
        return tagsResponse(["huihui_ai/qwen3-abliterated:14b", "nomic-embed-text"])
      },
      env: { OLLAMA_HOST: "127.0.0.1:11434" },
    })
    expect(up.ollama.reachable).toBe(true)
    expect(up.ollama.error).toBeUndefined()
    expect(up.models.find((m) => m.id === "g18-qwen3-14b")?.installed).toBe("installed")
    expect(up.models.find((m) => m.id === "g18-nomic-embed")?.installed).toBe("installed")
    expect(up.models.find((m) => m.id === "g18-mistral-small32-24b")?.installed).toBe("missing")
    expect(up.models.find((m) => m.id === "tts-piper")?.installed).toBe("not_applicable")

    const down = await getInstalledStatus({
      fetchImpl: async () => {
        throw new Error("connect ECONNREFUSED")
      },
      env: { OLLAMA_HOST: "127.0.0.1:11434" },
    })
    expect(down.ollama).toMatchObject({ reachable: false, host: "http://127.0.0.1:11434" })
    expect(down.ollama.error).toMatch(/ECONNREFUSED/)
    expect(down.models.filter((m) => m.ollamaTag).every((m) => m.installed === "unknown")).toBe(true)
    expect(down.models.some((m) => m.installed === "installed")).toBe(false)
    expect(down.models.find((m) => m.id === "g18-qwen3-14b")?.installError).toMatch(/ECONNREFUSED/)
    expect(down.models.find((m) => m.id === "hist-whisper")?.installed).toBe("not_applicable")
  })

  it("reports HTTP errors as unknown, not installed", async () => {
    const res = await getInstalledStatus({
      fetchImpl: async () => tagsResponse([], 503),
      env: { OLLAMA_HOST: "http://127.0.0.1:11434" },
    })
    expect(res.ollama).toEqual({ reachable: false, host: "http://127.0.0.1:11434", error: "HTTP 503" })
    expect(res.models.find((m) => m.id === "g18-qwen3-14b")?.installed).toBe("unknown")
  })
})

describe("GET /api/models", () => {
  it("refuses an unauthenticated caller before probing Ollama", async () => {
    delete process.env.HUB_API_TOKEN
    delete process.env.OPERATOR_API_TOKEN
    delete process.env.HEIMDALL_API_KEY
    delete process.env.HUB_OPEN_LAB
    delete process.env.SECURE_MODE
    const { GET } = await import("@/app/api/models/route")
    const denied = await GET(new Request("http://127.0.0.1/api/models"))
    expect(denied.status).toBe(403)
  })

  it("returns the catalog merged with the probe", async () => {
    const { GET } = await import("@/app/api/models/route")
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => tagsResponse(["qwen3.8:27b"])) as typeof fetch
    try {
      const res = await GET(authedRequest("http://127.0.0.1/api/models"))
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        ok: boolean
        ollama: { reachable: boolean; host: string }
        recommended: { pull: string }
        models: Array<{ id: string; installed: string; supportsThinking?: boolean }>
      }
      expect(body.ok).toBe(true)
      expect(body.ollama.reachable).toBe(true)
      expect(body.recommended.pull).toBe("ollama pull huihui_ai/Qwen3.8-abliterated:27b")
      expect(body.models.find((m) => m.id === "g18-qwen38-27b")?.installed).toBe("installed")
      expect(body.models.find((m) => m.id === "g18-mistral-small32-24b")?.supportsThinking).toBe(false)
    } finally {
      globalThis.fetch = realFetch
    }
  })
})
