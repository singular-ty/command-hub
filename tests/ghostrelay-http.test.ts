import { describe, expect, it } from "vitest"
import { ghostRelayHttpComplete, httpAdapterConfig, remoteDispatchAllowed } from "@/lib/ghostrelay/http"
import type { ProbeHooks } from "@/lib/compute-fabric/probe"

describe("GhostRelay HTTP adapters", () => {
  it("reports not_configured when the provider key is unset", () => {
    const cfg = httpAdapterConfig("anthropic", { env: {} })
    expect(cfg.configured).toBe(false)
    expect(cfg.key).toBeNull()
    expect(httpAdapterConfig("groq", { env: {} }).configured).toBe(false)
    expect(httpAdapterConfig("openrouter", { env: {} }).configured).toBe(false)
    expect(httpAdapterConfig("openai-compatible", { env: { COMPUTE_OPENAI_API_KEY: "sk-test" } }).configured).toBe(false)
  })

  it("blocks PRIVATE and local-only context before any network call", async () => {
    expect(remoteDispatchAllowed({ privacy: "local-only" }).allowed).toBe(false)
    expect(remoteDispatchAllowed({ privacy: "remote-ok", contextTags: ["private"] }).allowed).toBe(false)
    expect(remoteDispatchAllowed({ privacy: "remote-ok", routeClass: "private" }).allowed).toBe(false)
    expect(remoteDispatchAllowed({ privacy: "remote-ok" }).allowed).toBe(true)

    let called = 0
    const hooks: ProbeHooks = {
      env: { GROQ_API_KEY: "secret-groq-key", GROQ_OPS_MODEL: "test-model" },
      postJson: async () => {
        called += 1
        return { ok: true, status: 200, body: { choices: [{ message: { content: "should-not-run" } }] } }
      },
    }
    const result = await ghostRelayHttpComplete(
      {
        provider: "groq",
        messages: [{ role: "user", content: "hello" }],
        privacy: "remote-ok",
        contextTags: ["private"],
        model: "test-model",
      },
      hooks,
    )
    expect(result.status).toBe("policy_denied")
    expect(result.fetched).toBe(false)
    expect(called).toBe(0)
    expect(JSON.stringify(result)).not.toContain("secret-groq-key")
    expect(result.text).toBeNull()
  })

  it("does not invent a completion when the adapter is not_configured", async () => {
    let called = 0
    const result = await ghostRelayHttpComplete(
      { provider: "anthropic", messages: [{ role: "user", content: "hi" }], privacy: "remote-ok", model: "claude-test" },
      { env: {}, postJson: async () => { called += 1; return { ok: true, status: 200, body: { content: [{ type: "text", text: "fake" }] } } } },
    )
    expect(result.status).toBe("not_configured")
    expect(result.fetched).toBe(false)
    expect(result.text).toBeNull()
    expect(called).toBe(0)
  })

  it("posts to the real Anthropic URL when a key is set, without returning the key", async () => {
    const seen: { url?: string; headers?: Record<string, string> } = {}
    const result = await ghostRelayHttpComplete(
      { provider: "anthropic", messages: [{ role: "user", content: "ping" }], privacy: "remote-ok", model: "claude-test" },
      {
        env: { ANTHROPIC_API_KEY: "secret-anthropic-key" },
        postJson: async (url, headers) => {
          seen.url = url; seen.headers = headers
          return { ok: true, status: 200, body: { content: [{ type: "text", text: "measured reply" }] } }
        },
      },
    )
    expect(result.status).toBe("completed")
    expect(result.fetched).toBe(true)
    expect(result.text).toBe("measured reply")
    expect(seen.url).toBe("https://api.anthropic.com/v1/messages")
    expect(seen.headers?.["x-api-key"]).toBe("secret-anthropic-key")
    expect(JSON.stringify(result)).not.toContain("secret-anthropic-key")
  })

  it("posts Groq and OpenRouter to their public API roots when configured", async () => {
    const urls: string[] = []
    const hooks = (env: Record<string, string>): ProbeHooks => ({
      env,
      postJson: async (url) => {
        urls.push(url)
        return { ok: true, status: 200, body: { choices: [{ message: { content: "ok" } }] } }
      },
    })
    const groq = await ghostRelayHttpComplete(
      { provider: "groq", messages: [{ role: "user", content: "x" }], privacy: "remote-ok", model: "test-model" },
      hooks({ GROQ_API_KEY: "secret-groq-key" }),
    )
    const or = await ghostRelayHttpComplete(
      { provider: "openrouter", messages: [{ role: "user", content: "x" }], privacy: "remote-ok", model: "test-model" },
      hooks({ OPENROUTER_API_KEY: "secret-or-key" }),
    )
    expect(groq.status).toBe("completed")
    expect(or.status).toBe("completed")
    expect(urls).toEqual([
      "https://api.groq.com/openai/v1/chat/completions",
      "https://openrouter.ai/api/v1/chat/completions",
    ])
    expect(JSON.stringify({ groq, or })).not.toMatch(/secret-groq-key|secret-or-key/)
  })
})
