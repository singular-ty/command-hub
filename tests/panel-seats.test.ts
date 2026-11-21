/**
 * S3v3n Panel — real seats, no mock fallback.
 * Transport tests use real loopback HTTP servers (tests/helpers/local-chat-server.ts) speaking
 * the Ollama, OpenAI-chat and Ghostlight Vault wire formats; the Twin seat indexes a small
 * on-disk FIXTURE vault. A final live test hits this box's real Ollama when it is reachable.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { startLocalChatServer } from "./helpers/local-chat-server"

let dir: string
let panel: typeof import("@/lib/s3v3n-panel/panel")
let harness: typeof import("@/lib/selfHealing/S3v3nPanel")
let twin: typeof import("@/lib/ai/operator-twin")
let ollama: Awaited<ReturnType<typeof startLocalChatServer>>
let cloud: Awaited<ReturnType<typeof startLocalChatServer>>
let vault: Awaited<ReturnType<typeof startLocalChatServer>>
const DEAD = "http://127.0.0.1:9" // discard port: nothing listens

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "panel-seats-"))
  fs.mkdirSync(path.join(dir, "vaults", "chatgpt-vault"), { recursive: true })
  fs.writeFileSync(
    path.join(dir, "vaults", "chatgpt-vault", "FIXTURE_heimdall_notes.md"),
    "# FIXTURE heimdall handshake\nThe heimdall handshake script is pinned by sha256 before it runs.\n",
  )
  ollama = await startLocalChatServer((r) =>
    r.url === "/api/tags"
      ? { json: { models: [{ name: "qwen2.5:0.5b", size: 397821319 }] } }
      : { json: { model: r.body.model, message: { role: "assistant", content: `local answer: ${(r.body.messages as Array<{ content: string }>).at(-1)?.content.slice(0, 40)}` } } },
  )
  cloud = await startLocalChatServer((r) => ({ json: { model: r.body.model, choices: [{ message: { content: "remote answer about the heimdall handshake pin" } }] } }))
  vault = await startLocalChatServer((r) =>
    r.headers.authorization !== "Bearer vault-test-token"
      ? { status: 401, json: { ok: false, error: "unauthorized" } }
      : { json: { query: "x", count: 1, backend: "fts5", hits: [{ conversation_id: "c1", role: "user", snip: "handshake pin discussion", create_time: "2026-11-01", title: "Heimdall" }] } },
  )
  vi.stubEnv("S3V3N_TEAM_BUS_DIR", path.join(dir, "team"))
  vi.stubEnv("TWIN_INDEX_DIR", path.join(dir, "twin-index"))
  vi.stubEnv("HUB_VAULT_BASE", path.join(dir, "vaults"))
  vi.stubEnv("GHOSTLIGHT_VAULT_URL", vault.base)
  vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "vault-test-token")
  vi.resetModules()
  const store = await import("@/lib/compute-fabric/store")
  store.setFabricDataDirForTests(path.join(dir, "fabric"))
  panel = await import("@/lib/s3v3n-panel/panel")
  harness = await import("@/lib/selfHealing/S3v3nPanel")
  twin = await import("@/lib/ai/operator-twin")
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await Promise.all([ollama.close(), cloud.close(), vault.close()])
  fs.rmSync(dir, { recursive: true, force: true })
})

const offline = { OLLAMA_BASE_URL: DEAD }

describe("S3v3n panel seats", () => {
  it("returns unavailable + needs for every seat when nothing is reachable — no fabricated output", async () => {
    vi.stubEnv("GHOSTLIGHT_VAULT_URL", DEAD)
    const run = await panel.runPanel("how is the handshake pinned?", { includeOwnedCloud: true, ctx: { hooks: { env: offline } } })
    vi.stubEnv("GHOSTLIGHT_VAULT_URL", vault.base)
    expect(run.seats).toHaveLength(8)
    expect(run.answered).toBe(0)
    expect(run.aggregate).toBeNull()
    for (const s of run.seats) {
      expect(s.status).not.toBe("answered")
      expect(s.text).toBeNull()
      expect(s.agreement).toBeNull()
    }
    const needs = Object.fromEntries(run.seats.map((s) => [s.seat, s.needs]))
    expect(needs.ollama).toContain("local text model")
    expect(needs.groq).toContain("GROQ_API_KEY")
    expect(needs.xai).toContain("XAI_API_KEY")
    expect(needs.openai).toContain("OPENAI_API_KEY")
    expect(needs.venice).toContain("VENICE_API_KEY")
    expect(needs["twin-rag"]).toContain("Twin index")
    expect(needs["ghostlight-vault"]).toContain("Ghostlight Vault")
    const result = harness.toPanelResult(run)
    expect(result.ok).toBe(false)
    expect(result.privacyMode).toBe("NO_SEAT_ANSWERED")
    expect(result.responses).toEqual([])
  })

  it("routes ollama and axios through GhostRelay PRIVATE to the local runtime", async () => {
    const before = ollama.seen.length
    const run = await panel.runPanel("status of heimdall", { seats: ["ollama", "axios"], ctx: { hooks: { env: { OLLAMA_BASE_URL: ollama.base } } } })
    const chats = ollama.seen.slice(before).filter((r) => r.url === "/api/chat")
    expect(chats).toHaveLength(2)
    expect(chats.every((c) => c.body.model === "qwen2.5:0.5b" && c.body.stream === false)).toBe(true)
    const axiosReq = chats.find((c) => (c.body.messages as Array<{ role: string }>)[0].role === "system")
    expect(axiosReq).toBeTruthy()
    for (const s of run.seats) {
      expect(s.status).toBe("answered")
      expect(s.locality).toBe("local")
      expect(s.route?.outcome).toBe("routed_local")
      expect(s.text).toContain("local answer: status of heimdall")
    }
    // two generative answers → a measured agreement score
    expect(run.seats.every((s) => typeof s.agreement === "number")).toBe(true)
  })

  it("remote seats use GhostRelay HTTP and name exactly what is missing", async () => {
    const env = { OLLAMA_BASE_URL: DEAD, XAI_API_KEY: "test-xai", XAI_BASE_URL: cloud.base, XAI_OPS_MODEL: "grok-test", GROQ_API_KEY: "test-groq", GROQ_BASE_URL: cloud.base }
    const run = await panel.runPanel("q", { seats: ["xai", "groq", "venice"], includeOwnedCloud: true, ctx: { hooks: { env } } })
    const by = Object.fromEntries(run.seats.map((s) => [s.seat, s]))
    expect(by.xai.status).toBe("answered")
    expect(by.xai.model).toBe("xai:grok-test")
    expect(by.xai.locality).toBe("remote")
    expect(by.groq.needs).toContain("GROQ_OPS_MODEL")
    expect(by.venice.needs).toContain("VENICE_API_KEY")
    const off = await panel.runPanel("q", { seats: ["xai"], includeOwnedCloud: false, ctx: { hooks: { env } } })
    expect(off.seats[0].needs).toContain("includeOwnedCloud")
  })

  it("Ghostlight seat uses the real vault client; a rejected token is reported, not hidden", async () => {
    const ok = await panel.runPanel("handshake", { seats: ["ghostlight-vault"] })
    expect(ok.seats[0].status).toBe("answered")
    expect(ok.seats[0].hits).toBe(1)
    expect(ok.seats[0].text).toContain("handshake pin discussion")
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "wrong")
    const bad = await panel.runPanel("handshake", { seats: ["ghostlight-vault"] })
    vi.stubEnv("GHOSTLIGHT_VAULT_TOKEN", "vault-test-token")
    expect(bad.seats[0].status).toBe("unavailable")
    expect(bad.seats[0].needs).toContain("GHOSTLIGHT_VAULT_TOKEN")
  })

  it("Twin seat retrieves from a built index over on-disk vault files", async () => {
    twin.buildTwinIndex({ force: true })
    const run = await panel.runPanel("heimdall handshake sha256", { seats: ["twin-rag"] })
    expect(run.seats[0].status).toBe("answered")
    expect(run.seats[0].hits).toBeGreaterThan(0)
    expect(run.seats[0].text).toContain("FIXTURE")
  })

  it("hands a task from twin-rag to ollama over the seat bus, and refuses to hand vault context to a remote seat", async () => {
    const before = ollama.seen.length
    const run = await panel.runPanel("heimdall handshake sha256", {
      seats: ["twin-rag", "ollama"],
      handoff: { from: "twin-rag", to: "ollama" },
      ctx: { hooks: { env: { OLLAMA_BASE_URL: ollama.base } } },
    })
    expect(run.handoff?.status).toBe("answered")
    const handed = run.seats.find((s) => s.handoffFrom === "twin-rag")!
    expect(handed.seat).toBe("ollama")
    const chat = ollama.seen.slice(before).find((r) => r.url === "/api/chat")!
    expect(JSON.stringify(chat.body.messages)).toContain("context handed over by seat twin-rag")
    expect(run.aggregate?.basis).toContain("handoff")
    const kinds = run.messages.filter((m) => m.taskId === run.handoff?.taskId).map((m) => `${m.from}>${m.to}:${m.kind}`)
    expect(kinds).toEqual(["twin-rag>ollama:task", "ollama>twin-rag:result"])

    const cloudBefore = cloud.seen.length
    const remote = await panel.runPanel("heimdall handshake sha256", {
      seats: ["twin-rag", "xai"],
      includeOwnedCloud: true,
      handoff: { from: "twin-rag", to: "xai" },
      ctx: { hooks: { env: { OLLAMA_BASE_URL: DEAD, XAI_API_KEY: "test-xai", XAI_BASE_URL: cloud.base, XAI_OPS_MODEL: "grok-test" } } },
    })
    expect(remote.handoff?.status).toBe("unavailable")
    expect(remote.handoff?.detail).toContain("PRIVATE")
    expect(cloud.seen.length).toBe(cloudBefore)
  })
})

describe("S3v3n panel against this box's real Ollama (skips when unreachable)", () => {
  it("live: ollama seat answers from a real local model", async (ctx) => {
    const tags = await fetch("http://127.0.0.1:11434/api/tags", { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null)
    if (!tags?.models?.length) ctx.skip()
    const run = await panel.runPanel("In one sentence, what is a SHA-256 hash?", { seats: ["ollama"], ctx: { hooks: { env: { OLLAMA_BASE_URL: "http://127.0.0.1:11434" } }, maxTokens: 60 } })
    console.log("live ollama seat:", run.seats[0].status, run.seats[0].model, run.seats[0].latencyMs, "ms")
    expect(run.seats[0].status).toBe("answered")
    expect(run.seats[0].model).toMatch(/^ollama:/)
    expect((run.seats[0].text || "").length).toBeGreaterThan(0)
  }, 180_000)
})
