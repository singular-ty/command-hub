import { describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cai-chat-"))
process.env.COMPANION_DATA_DIR = tmp
process.env.COMPANION_MEMORY_KEY = "a".repeat(64)

const T = await import("@/lib/companion-ai/threads")
const S = await import("@/lib/companion-ai/stream")
const Pv = await import("@/lib/companion-ai/providers")
const { parseBlocks, visibleReply } = await import("@/components/companion-ai/markdown")
const { parseNdjsonChunk } = await import("@/components/companion-ai/ndjson")

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder()
  return new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(enc.encode(x)); c.close() } })
}

describe("companion threads (encrypted, local)", () => {
  it("create → append → list → rename → regenerate-truncate → delete", () => {
    const t = T.createThread()
    T.appendMessage(t.id, { role: "user", text: "How does spiral memory work?" })
    T.appendMessage(t.id, { role: "assistant", text: "It stores glyph traces.", ok: true })
    const list = T.listThreads()
    expect(list[0].id).toBe(t.id)
    expect(list[0].title).toMatch(/spiral memory/i)
    expect(T.historyFor(t.id)).toEqual([{ role: "user", text: "How does spiral memory work?" }, { role: "assistant", text: "It stores glyph traces." }])
    expect(T.renameThread(t.id, "Memory talk")?.title).toBe("Memory talk")
    const lastUser = T.truncateToLastUser(t.id)
    expect(lastUser?.text).toMatch(/spiral/)
    expect(T.getThread(t.id)?.messages).toHaveLength(1)
    expect(T.deleteThread(t.id)).toBe(true)
    expect(T.getThread(t.id)).toBeNull()
  })
  it("is encrypted at rest (no plaintext on disk)", () => {
    const t = T.createThread()
    T.appendMessage(t.id, { role: "user", text: "plaintext-canary-7781" })
    const files = fs.readdirSync(tmp).map((f) => path.join(tmp, f)).filter((f) => fs.statSync(f).isFile())
    expect(files.length).toBeGreaterThan(0)
    for (const f of files) expect(fs.readFileSync(f, "utf8")).not.toContain("plaintext-canary-7781")
  })
})

describe("Ollama stream reader", () => {
  it("joins tokens across split NDJSON chunks and reads eval stats", async () => {
    const toks: string[] = []
    const lines = [
      JSON.stringify({ model: "qwen3:14b", message: { content: "Hel" }, done: false }),
      JSON.stringify({ model: "qwen3:14b", message: { content: "lo" }, done: false }),
      JSON.stringify({ model: "qwen3:14b", message: { content: "" }, done: true, eval_count: 20, eval_duration: 1e9 }),
    ].join("\n") + "\n"
    const r = await S.readOllamaStream(streamOf([lines.slice(0, 30), lines.slice(30, 77), lines.slice(77)]), (t) => toks.push(t))
    expect(toks.join("")).toBe("Hello")
    expect(r.text).toBe("Hello")
    expect(r.model).toBe("qwen3:14b")
    expect(r.evalCount).toBe(20)
    expect(r.error).toBeNull()
  })
  it("surfaces an Ollama error line", async () => {
    const r = await S.readOllamaStream(streamOf([JSON.stringify({ error: "model not found" }) + "\n"]), () => {})
    expect(r.error).toMatch(/not found/)
  })
})

describe("model pick validation", () => {
  it("rejects uninstalled Ollama models and keyless cloud providers", () => {
    expect(Pv.validatePick("ollama", "qwen3:14b", ["qwen3:14b"], {})).toBeNull()
    expect(Pv.validatePick("ollama", "nope:1b", ["qwen3:14b"], {})).toMatch(/not installed/)
    expect(Pv.validatePick("groq", undefined, [], {})).toMatch(/no API key/)
    expect(Pv.validatePick("groq", undefined, [], { GROQ_API_KEY: "x" })).toBeNull()
    expect(Pv.validatePick("bogus", undefined, [], {})).toMatch(/unknown/)
  })
  it("ollamaHealth reports down honestly when the host is unreachable", async () => {
    const h = await Pv.ollamaHealth({ fresh: true, fetchImpl: (async () => { throw new Error("ECONNREFUSED") }) as unknown as typeof fetch })
    expect(h.up).toBe(false)
    expect(h.error).toMatch(/ECONNREFUSED/)
  })
})

describe("chat UI helpers", () => {
  it("parses markdown blocks incl. an unterminated (streaming) fence", () => {
    const b = parseBlocks("## Plan\n- one\n- two\n\n```ts\nconst a = 1\n```\ntext\n```py\nprint(1)")
    expect(b.map((x) => x.kind)).toEqual(["heading", "list", "code", "para", "code"])
    expect(b[2]).toMatchObject({ lang: "ts", code: "const a = 1", open: false })
    expect(b[4]).toMatchObject({ lang: "py", open: true })
  })
  it("hides <think> reasoning and action fences", () => {
    expect(visibleReply("<think>hmm</think>Hi")).toEqual({ text: "Hi", thinking: false })
    expect(visibleReply("<think>still going").thinking).toBe(true)
    expect(visibleReply("Do it\n```companion-action\n{\"tool\":\"x\"}\n```").text.trim()).toBe("Do it")
  })
  it("NDJSON splitter keeps the partial tail", () => {
    const p = parseNdjsonChunk('{"type":"token","text":"a"}\n{"type":"tok')
    expect(p.events).toEqual([{ type: "token", text: "a" }])
    expect(p.rest).toBe('{"type":"tok')
  })
})
