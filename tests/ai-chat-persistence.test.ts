/**
 * /ai-hub engine chat persistence: SQLite store, zod schemas, and the routes (auth fail-closed, memory across "refresh").
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const chatMock = vi.fn()
vi.mock("@/lib/llm", () => ({ chat: (...a: unknown[]) => chatMock(...a) }))

import { closeChatDb, appendMessage, createConversation, getContext, getConversation, getMessages, listConversations, updateConversation } from "@/lib/ai-chat/store"
import { CREATE_CONVERSATION_BODY, LIST_QUERY, PATCH_CONVERSATION_BODY } from "@/lib/ai-chat/schemas"
import { GET as listGET, POST as createPOST } from "@/app/api/ai-chat/conversations/route"
import { GET as oneGET, PATCH as onePATCH } from "@/app/api/ai-chat/conversations/[id]/route"
import { POST as chatPOST } from "@/app/api/engines/[engine]/chat/route"

const env = { ...process.env }
let dir = ""
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "aichat-"))
  process.env.HUB_AI_CHAT_DB = path.join(dir, "chats.sqlite")
  process.env.HUB_API_TOKEN = "unit-test-token"
  delete process.env.SECURE_MODE
  closeChatDb()
  chatMock.mockReset()
})
afterEach(() => {
  closeChatDb()
  process.env = { ...env }
  fs.rmSync(dir, { recursive: true, force: true })
})

const H = { authorization: "Bearer unit-test-token", "content-type": "application/json" }
const post = (url: string, body: unknown, headers: Record<string, string> = H) =>
  new Request(url, { method: "POST", headers, body: JSON.stringify(body) })
const ctxEngine = (engine: string) => ({ params: Promise.resolve({ engine }) })
const ctxId = (id: string) => ({ params: Promise.resolve({ id }) })

describe("store", () => {
  it("creates threads, appends, lists newest first, derives a title", () => {
    const a = createConversation("axios", undefined, [{ role: "user", content: "  hello   there  " }])
    expect(a.title).toBe("hello there")
    const b = createConversation("axios", "second")
    appendMessage(a.id, "assistant", "hi", "ollama · m")
    createConversation("heimdall")
    const list = listConversations({ engine: "axios" })
    expect(list.map((c) => c.id)).toEqual([a.id, b.id]) // a updated after b
    expect(list[0].messageCount).toBe(2)
    expect(listConversations().length).toBe(3)
  })
  it("persists across a closed handle (simulated process restart)", () => {
    const c = createConversation("axios", "t")
    appendMessage(c.id, "user", "remember me")
    closeChatDb()
    expect(getMessages(c.id).map((m) => m.content)).toEqual(["remember me"])
    expect(fs.existsSync(process.env.HUB_AI_CHAT_DB!)).toBe(true)
  })
  it("context keeps order, caps at limit and excludes error replies", () => {
    const c = createConversation("axios", "t")
    for (let i = 0; i < 10; i++) appendMessage(c.id, i % 2 ? "assistant" : "user", `m${i}`)
    appendMessage(c.id, "assistant", "boom", "error")
    const ctx = getContext(c.id, 4)
    expect(ctx.map((m) => m.content)).toEqual(["m6", "m7", "m8", "m9"])
  })
  it("archive hides a thread from the list but keeps its messages", () => {
    const c = createConversation("axios", "t", [{ role: "user", content: "x" }])
    updateConversation(c.id, { archived: true })
    expect(listConversations({ engine: "axios" })).toHaveLength(0)
    expect(listConversations({ engine: "axios", includeArchived: true })).toHaveLength(1)
    expect(getMessages(c.id)).toHaveLength(1)
    expect(updateConversation("00000000-0000-4000-8000-000000000000", { title: "n" })).toBeNull()
    expect(getConversation(c.id)?.archived).toBe(true)
  })
  it("stores hostile text as data (parameterised SQL)", () => {
    const c = createConversation("axios", "t")
    appendMessage(c.id, "user", "'); DROP TABLE messages;--")
    expect(getMessages(c.id)[0].content).toContain("DROP TABLE")
    expect(listConversations()).toHaveLength(1)
  })
})

describe("schemas", () => {
  it("rejects bad engine ids, empty patch and oversized seeds", () => {
    expect(CREATE_CONVERSATION_BODY.safeParse({ engine: "../etc" }).success).toBe(false)
    expect(PATCH_CONVERSATION_BODY.safeParse({}).success).toBe(false)
    expect(CREATE_CONVERSATION_BODY.safeParse({ engine: "axios", messages: Array(101).fill({ role: "user", content: "x" }) }).success).toBe(false)
    expect(LIST_QUERY.parse({}).limit).toBe(50)
    expect(LIST_QUERY.safeParse({ limit: "999" }).success).toBe(false)
  })
})

describe("routes", () => {
  it("fail closed without a token", async () => {
    const bad = { "content-type": "application/json" }
    expect((await listGET(new Request("http://h/api/ai-chat/conversations"))).status).toBe(401)
    expect((await createPOST(post("http://h/x", { engine: "axios" }, bad))).status).toBe(401)
    expect((await chatPOST(post("http://h/x", { messages: [{ role: "user", content: "hi" }] }, bad), ctxEngine("axios"))).status).toBe(401)
  })
  it("create validates engine and body", async () => {
    expect((await createPOST(post("http://h/x", { engine: "nope" }))).status).toBe(404)
    expect((await createPOST(post("http://h/x", { engine: "BAD ID" }))).status).toBe(400)
    const ok = await createPOST(post("http://h/x", { engine: "axios", messages: [{ role: "user", content: "seed" }] }))
    expect(ok.status).toBe(201)
    const j = await ok.json()
    expect(j.conversation.messageCount).toBe(1)
  })
  it("chat with conversationId: saves both turns and the model gets prior turns after a 'refresh'", async () => {
    chatMock.mockResolvedValue({ ok: true, text: "reply-1", provider: "ollama", model: "m" })
    const conv = (await (await createPOST(post("http://h/x", { engine: "axios" }))).json()).conversation
    let r = await chatPOST(post("http://h/x", { conversationId: conv.id, messages: [{ role: "user", content: "my name is S3v3n" }] }), ctxEngine("axios"))
    expect(r.status).toBe(200)
    expect((await r.json()).persisted).toBe(true)
    // "page refresh": client forgets everything and only sends the new message
    chatMock.mockResolvedValue({ ok: true, text: "reply-2", provider: "ollama", model: "m" })
    r = await chatPOST(post("http://h/x", { conversationId: conv.id, messages: [{ role: "user", content: "what is my name?" }] }), ctxEngine("axios"))
    expect(r.status).toBe(200)
    const sent = chatMock.mock.calls[1][0].messages as { role: string; content: string }[]
    expect(sent.map((m) => m.content)).toEqual(["my name is S3v3n", "reply-1", "what is my name?"])
    const got = await (await oneGET(new Request("http://h/x", { headers: H }), ctxId(conv.id))).json()
    expect(got.messages.map((m: { content: string }) => m.content)).toEqual(["my name is S3v3n", "reply-1", "what is my name?", "reply-2"])
  })
  it("failed model call is saved as an error row and never fed back as context", async () => {
    const conv = (await (await createPOST(post("http://h/x", { engine: "axios" }))).json()).conversation
    chatMock.mockResolvedValue({ ok: false, error: "provider down" })
    const r = await chatPOST(post("http://h/x", { conversationId: conv.id, messages: [{ role: "user", content: "a" }] }), ctxEngine("axios"))
    expect(r.status).toBe(502)
    chatMock.mockResolvedValue({ ok: true, text: "fine", provider: "p", model: "m" })
    await chatPOST(post("http://h/x", { conversationId: conv.id, messages: [{ role: "user", content: "b" }] }), ctxEngine("axios"))
    expect((chatMock.mock.calls[1][0].messages as { content: string }[]).map((m) => m.content)).toEqual(["a", "b"])
  })
  it("rejects a conversation that belongs to another engine / bad id; stateless path unchanged", async () => {
    const conv = (await (await createPOST(post("http://h/x", { engine: "heimdall" }))).json()).conversation
    expect((await chatPOST(post("http://h/x", { conversationId: conv.id, messages: [{ role: "user", content: "x" }] }), ctxEngine("axios"))).status).toBe(404)
    expect((await chatPOST(post("http://h/x", { conversationId: "nope", messages: [{ role: "user", content: "x" }] }), ctxEngine("axios"))).status).toBe(400)
    chatMock.mockResolvedValue({ ok: true, text: "t", provider: "p", model: "m" })
    const r = await chatPOST(post("http://h/x", { messages: [{ role: "user", content: "stateless" }] }), ctxEngine("axios"))
    expect(r.status).toBe(200)
    expect((await r.json()).conversationId).toBeNull()
  })
  it("PATCH renames and archives", async () => {
    const conv = (await (await createPOST(post("http://h/x", { engine: "axios" }))).json()).conversation
    const r = await onePATCH(new Request("http://h/x", { method: "PATCH", headers: H, body: JSON.stringify({ title: "Renamed", archived: true }) }), ctxId(conv.id))
    expect((await r.json()).conversation).toMatchObject({ title: "Renamed", archived: true })
    expect((await onePATCH(new Request("http://h/x", { method: "PATCH", headers: H, body: "{}" }), ctxId(conv.id))).status).toBe(400)
  })
})