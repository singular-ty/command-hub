import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { ghostRelayHttpComplete, httpAdapterConfig } from "@/lib/ghostrelay/http"
import { startLocalChatServer } from "./helpers/local-chat-server"

describe("GhostRelay xAI + Venice HTTP adapters", () => {
  let srv: Awaited<ReturnType<typeof startLocalChatServer>>
  beforeAll(async () => {
    srv = await startLocalChatServer((r) => ({ json: { model: r.body.model, choices: [{ message: { content: `echo:${(r.body.messages as Array<{ content: string }>).at(-1)?.content}` } }] } }))
  })
  afterAll(async () => srv.close())

  it("are not_configured without their keys and never fetch", async () => {
    expect(httpAdapterConfig("xai", { env: {} }).configured).toBe(false)
    expect(httpAdapterConfig("venice", { env: {} }).configured).toBe(false)
    const r = await ghostRelayHttpComplete({ provider: "venice", messages: [{ role: "user", content: "x" }], privacy: "remote-ok" }, { env: {} })
    expect(r.status).toBe("not_configured")
    expect(r.fetched).toBe(false)
    expect(r.error).toContain("venice")
  })

  it("default to the vendors' real endpoints", () => {
    expect(httpAdapterConfig("xai", { env: { XAI_API_KEY: "k" } }).url).toBe("https://api.x.ai/v1/chat/completions")
    expect(httpAdapterConfig("venice", { env: { VENICE_API_KEY: "k" } }).url).toBe("https://api.venice.ai/api/v1/chat/completions")
  })

  it("require a model env instead of inventing one", async () => {
    const r = await ghostRelayHttpComplete(
      { provider: "xai", messages: [{ role: "user", content: "x" }], privacy: "remote-ok" },
      { env: { XAI_API_KEY: "k", XAI_BASE_URL: srv.base } },
    )
    expect(r.status).toBe("model_required")
  })

  it("make a real HTTP call with bearer auth and parse the reply (loopback server)", async () => {
    for (const [provider, env] of [
      ["xai", { XAI_API_KEY: "test-xai-key", XAI_BASE_URL: srv.base, XAI_OPS_MODEL: "grok-test" }],
      ["venice", { VENICE_API_KEY: "test-venice-key", VENICE_API_URL: srv.base, VENICE_OPS_MODEL: "venice-test" }],
    ] as const) {
      const r = await ghostRelayHttpComplete({ provider, messages: [{ role: "user", content: "ping" }], privacy: "remote-ok" }, { env })
      expect(r.status).toBe("completed")
      expect(r.text).toBe("echo:ping")
      expect(r.fetched).toBe(true)
      expect(JSON.stringify(r)).not.toContain("test-")
    }
    expect(srv.seen.map((s) => s.headers.authorization)).toEqual(["Bearer test-xai-key", "Bearer test-venice-key"])
    expect(srv.seen.map((s) => s.url)).toEqual(["/chat/completions", "/chat/completions"])
  })

  it("never send PRIVATE-tagged context", async () => {
    const before = srv.seen.length
    const r = await ghostRelayHttpComplete(
      { provider: "venice", messages: [{ role: "user", content: "secret" }], privacy: "remote-ok", contextTags: ["private"], model: "m" },
      { env: { VENICE_API_KEY: "k", VENICE_API_URL: srv.base } },
    )
    expect(r.status).toBe("policy_denied")
    expect(srv.seen.length).toBe(before)
  })
})
