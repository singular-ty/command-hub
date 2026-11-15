/**
 * /api/companion/assistant — hub auth, consent default-off, forget.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const saved = { ...process.env }
let dir = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ca-route-"))
  process.env.COMPANION_ASSISTANT_DATA_DIR = dir
  process.env.HUB_API_TOKEN = "hub-test-token-123"
  delete process.env.HUB_OPEN_LAB
  vi.resetModules()
})
afterEach(() => {
  process.env = { ...saved }
  fs.rmSync(dir, { recursive: true, force: true })
})

const URL_ = "http://hub.local/api/companion/assistant"
const post = (body: unknown, token: string | null = "hub-test-token-123", user = "alice") =>
  new Request(URL_, {
    method: "POST",
    headers: { "content-type": "application/json", "x-companion-user": user, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

describe("/api/companion/assistant", () => {
  it("rejects unauthenticated and wrong-token callers", async () => {
    const { GET, POST } = await import("@/app/api/companion/assistant/route")
    expect((await GET(new Request(URL_))).status).toBe(401)
    expect((await POST(post({ action: "message", text: "/help" }, null))).status).toBe(401)
    expect((await POST(post({ action: "message", text: "/help" }, "wrong"))).status).toBe(401)
  })

  it("fails closed when no hub token is configured", async () => {
    delete process.env.HUB_API_TOKEN
    delete process.env.OPERATOR_API_TOKEN
    delete process.env.HEIMDALL_API_KEY
    process.env.HUB_OPEN_LAB = "1"
    const { POST } = await import("@/app/api/companion/assistant/route")
    expect((await POST(post({ action: "message", text: "/help" }, null))).status).toBe(403)
  })

  it("starts with learn/voice/text OFF and stores nothing", async () => {
    const { GET, POST } = await import("@/app/api/companion/assistant/route")
    const s = await (await GET(new Request(URL_, { headers: { authorization: "Bearer hub-test-token-123", "x-companion-user": "alice" } }))).json()
    expect(s.consent).toMatchObject({ learn: false, voice: false, storeText: false })
    expect(s.storage).toEqual({ exists: false, events: 0, bytes: 0 })
    expect(s.knowledge.counts.module).toBeGreaterThan(0)
    const m = await (await POST(post({ action: "message", text: "what is compute" }))).json()
    expect(m.intent).toBe("explain")
    expect(m.recorded).toEqual({ recorded: false, reason: "learn_mode_off" })
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it("consent opt-in records, forget deletes", async () => {
    const { POST } = await import("@/app/api/companion/assistant/route")
    expect((await (await POST(post({ action: "consent", learn: "true" }))).json()).consent.learn).toBe(false)
    expect((await (await POST(post({ action: "consent", learn: true }))).json()).consent.learn).toBe(true)
    const m = await (await POST(post({ action: "message", text: "what is compute" }))).json()
    expect(m.recorded).toEqual({ recorded: true })
    const p = await (await POST(post({ action: "predict", tzOffsetMinutes: 300 }))).json()
    expect(p.prediction.events).toBe(1)
    const f = await (await POST(post({ action: "forget" }))).json()
    expect(f.deleted).toBe(true)
    const p2 = await (await POST(post({ action: "predict" }))).json()
    expect(p2.prediction.events).toBe(0)
  })

  it("keeps users separate", async () => {
    const { POST } = await import("@/app/api/companion/assistant/route")
    await POST(post({ action: "consent", learn: true }, undefined, "alice"))
    await POST(post({ action: "message", text: "what is nex" }, undefined, "alice"))
    const bob = await (await POST(post({ action: "predict" }, undefined, "bob"))).json()
    expect(bob.prediction.events).toBe(0)
  })

  it("denies a destructive command through NEX without a Commander token", async () => {
    const { POST } = await import("@/app/api/companion/assistant/route")
    const r = await (await POST(post({ action: "message", text: "/purge", channel: "console" }))).json()
    expect(r.tool.status).toBe("denied")
    expect(r.tool.destructive).toBe(true)
  })

  it("validates input", async () => {
    const { POST } = await import("@/app/api/companion/assistant/route")
    expect((await POST(post({ action: "message", text: "" }))).status).toBe(400)
    expect((await POST(post({ action: "nope" }))).status).toBe(400)
    expect((await POST(post({ action: "message", text: "x".repeat(4001) }))).status).toBe(413)
  })
})
