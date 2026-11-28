/**
 * Local character-pack injection for /api/venice/chat.
 * Loopback Venice stand-in only — no vendor key, no answer-quality claims.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { vi } from "vitest"
import { readPackDigest } from "@/lib/venice/characters"
import {
  PACK_DIGEST_MAX,
  DEFAULT_CHAT_MAX_TOKENS,
  assembleVeniceChatMessages,
  resolveChatMaxTokens,
} from "@/lib/venice/chat-pack"
import { startLocalChatServer } from "./helpers/local-chat-server"
import { useTestHubToken } from "./helpers/hub-auth"

describe("assembleVeniceChatMessages", () => {
  it("injects the pack digest as the first system message", () => {
    const digest = readPackDigest("axios-vedic")
    expect(digest.ok).toBe(true)
    if (!digest.ok) return
    const out = assembleVeniceChatMessages({
      messages: [{ role: "user", content: "who are you" }],
      pack: "axios-vedic",
    })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.pack).toBe("axios-vedic")
    expect(out.packFile).toBe("system_digest.md")
    expect(out.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(out.lattice_sync).toBe(false)
    expect(out.messages[0].role).toBe("system")
    expect(out.messages[0].content).toContain("[LOCAL PACK · axios-vedic]")
    expect(out.messages[0].content).toContain("Adopt the persona in the digest below")
    expect(out.messages[0].content).toContain("data/venice-characters/axios-vedic/system_digest.md")
    expect(out.messages[0].content).toContain("HOLD_VYRNA_UNSYNC")
    expect(out.messages[0].content).toContain("lattice_sync: false")
    expect(out.messages[0].content).toContain("no persistent cloud memory")
    expect(out.messages[0].content).toContain("VEDIC AXIOS")
    expect(out.messages[0].content).toContain(digest.content.slice(0, 80))
    expect(out.messages[1]).toEqual({ role: "user", content: "who are you" })
    expect(out.digestTruncated).toBe(digest.content.length > PACK_DIGEST_MAX)
    if (out.digestTruncated) {
      expect(out.digestChars).toBe(PACK_DIGEST_MAX)
      expect(out.messages[0].content).toContain(`Digest truncated to first ${PACK_DIGEST_MAX} characters.`)
    }
  })

  it("does not fabricate a system message when no pack is selected", () => {
    const out = assembleVeniceChatMessages({
      messages: [
        { role: "system", content: "be a poet" },
        { role: "user", content: "hi" },
      ],
    })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.pack).toBeNull()
    expect(out.packFile).toBeNull()
    expect(out.digestChars).toBe(0)
    expect(out.digestTruncated).toBe(false)
    expect(out.messages).toEqual([
      { role: "system", content: "be a poet" },
      { role: "user", content: "hi" },
    ])
    expect(out.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(out.lattice_sync).toBe(false)
  })

  it("treats pack 'none' as no pack", () => {
    const out = assembleVeniceChatMessages({
      messages: [{ role: "user", content: "hi" }],
      pack: "none",
    })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.pack).toBeNull()
    expect(out.messages.some((m) => m.role === "system")).toBe(false)
  })

  it("returns 404 for an unknown pack and 400 for an unsafe slug", () => {
    const missing = assembleVeniceChatMessages({
      messages: [{ role: "user", content: "hi" }],
      pack: "not-a-real-pack",
    })
    expect(missing).toMatchObject({ ok: false, status: 404, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false })
    const unsafe = assembleVeniceChatMessages({
      messages: [{ role: "user", content: "hi" }],
      pack: "../etc",
    })
    expect(unsafe).toMatchObject({ ok: false, status: 400, hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false })
  })

  it("attaches optional Operator continuity after the pack digest", () => {
    const out = assembleVeniceChatMessages({
      messages: [{ role: "user", content: "scan" }],
      pack: "axios-vedic",
      continuity: "  Operator note: HOLD flags stay.  ",
    })
    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.continuityAttached).toBe(true)
    expect(out.messages[0].role).toBe("system")
    expect(out.messages[0].content).toContain("[LOCAL PACK · axios-vedic]")
    expect(out.messages[1].role).toBe("system")
    expect(out.messages[1].content).toContain("Operator continuity")
    expect(out.messages[1].content).toContain("Operator note: HOLD flags stay.")
    expect(out.messages[1].content).not.toContain("VENICE_PULSE_SCRIPT")
    expect(out.messages[2]).toEqual({ role: "user", content: "scan" })
  })

  it("defaults max_tokens to 2048 and caps at 4096", () => {
    expect(resolveChatMaxTokens(undefined)).toBe(DEFAULT_CHAT_MAX_TOKENS)
    expect(resolveChatMaxTokens(1024)).toBe(1024)
    expect(resolveChatMaxTokens(99999)).toBe(4096)
    expect(resolveChatMaxTokens(0)).toBe(DEFAULT_CHAT_MAX_TOKENS)
  })
})

describe("POST /api/venice/chat pack injection", () => {
  let srv: Awaited<ReturnType<typeof startLocalChatServer>>
  let POST: typeof import("@/app/api/venice/chat/route").POST
  let GET: typeof import("@/app/api/venice/chat/route").GET

  beforeAll(async () => {
    srv = await startLocalChatServer((r) => ({
      json: {
        id: "chat-test",
        model: r.body.model,
        choices: [
          {
            message: {
              role: "assistant",
              content: `echo:${(r.body.messages as Array<{ role: string; content: string }>).map((m) => m.role).join(",")}`,
            },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      },
    }))
    vi.stubEnv("VENICE_API_KEY", "test-venice-key")
    vi.stubEnv("VENICE_API_URL", srv.base)
    vi.resetModules()
    const mod = await import("@/app/api/venice/chat/route")
    POST = mod.POST
    GET = mod.GET
  })

  afterAll(async () => {
    vi.unstubAllEnvs()
    await srv.close()
  })

  function req(body: unknown) {
    return new Request("http://hub.local/api/venice/chat", {
      method: "POST",
      headers: { "content-type": "application/json", ...useTestHubToken() },
      body: JSON.stringify(body),
    })
  }

  it("sends the axios-vedic digest as the first system message and preserves HOLD flags", async () => {
    const before = srv.seen.length
    const res = await POST(
      req({
        pack: "axios-vedic",
        messages: [{ role: "user", content: "who are you" }],
      }),
    )
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(json.lattice_sync).toBe(false)
    expect(json.pack).toBe("axios-vedic")
    expect(json.packSource).toBe("LOCAL PACK")
    expect(json.packFile).toBe("system_digest.md")
    expect(json.max_tokens).toBe(DEFAULT_CHAT_MAX_TOKENS)
    expect(json.message.content).toBe("echo:system,user")
    expect(srv.seen.length).toBe(before + 1)
    const sent = srv.seen.at(-1)!.body as {
      messages: Array<{ role: string; content: string }>
      max_tokens: number
    }
    expect(sent.max_tokens).toBe(2048)
    expect(sent.messages[0].role).toBe("system")
    expect(sent.messages[0].content).toContain("[LOCAL PACK · axios-vedic]")
    expect(sent.messages[0].content).toContain("VEDIC AXIOS")
    expect(sent.messages[0].content).toContain("HOLD_VYRNA_UNSYNC")
    expect(sent.messages[1]).toEqual({ role: "user", content: "who are you" })
    expect(JSON.stringify(json)).not.toContain("test-venice-key")
  })

  it("does not fabricate a system message when no pack is sent", async () => {
    const before = srv.seen.length
    const res = await POST(
      req({
        messages: [
          { role: "system", content: "be a poet" },
          { role: "user", content: "hi" },
        ],
      }),
    )
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.ok).toBe(true)
    expect(json.pack).toBeNull()
    expect(json.packSource).toBeNull()
    expect(json.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(json.lattice_sync).toBe(false)
    expect(json.message.content).toBe("echo:system,user")
    expect(srv.seen.length).toBe(before + 1)
    const sent = srv.seen.at(-1)!.body as { messages: Array<{ role: string; content: string }> }
    expect(sent.messages).toEqual([
      { role: "system", content: "be a poet" },
      { role: "user", content: "hi" },
    ])
    expect(sent.messages[0].content).not.toContain("[LOCAL PACK")
  })

  it("returns 404 with HOLD flags for an unknown pack and never calls Venice", async () => {
    const before = srv.seen.length
    const res = await POST(req({ pack: "not-a-real-pack", messages: [{ role: "user", content: "hi" }] }))
    const json = await res.json()
    expect(res.status).toBe(404)
    expect(json.ok).toBe(false)
    expect(json.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(json.lattice_sync).toBe(false)
    expect(srv.seen.length).toBe(before)
  })

  it("documents default max_tokens and HOLD flags on GET", async () => {
    const res = await GET(new Request("http://hub.local/api/venice/chat", { headers: useTestHubToken() }))
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.defaultMaxTokens).toBe(2048)
    expect(json.packDigestMax).toBe(PACK_DIGEST_MAX)
    expect(json.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(json.lattice_sync).toBe(false)
    expect(json.note).toMatch(/not auto/i)
  })
})
