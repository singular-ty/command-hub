import { beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cai-mb-"))
process.env.COMPANION_DATA_DIR = tmp
process.env.AUDIT_LOG_DIR = path.join(tmp, "audit")
process.env.ECHONEXUS_DATA_DIR = path.join(tmp, "enx")

const P = await import("@/lib/companion-ai/permissions")
const A = await import("@/lib/companion-ai/actions")
const B = await import("@/lib/companion-ai/bridges")
const C = await import("@/lib/companion-ai/model-catalog")
const S = await import("@/lib/companion-ai/stream")
const { verifyAudit } = await import("@/lib/echonexus/bridge-policy")

beforeEach(() => {
  P.revokeAll()
  try { fs.unlinkSync(path.join(tmp, "actions.json")) } catch { /* none */ }
})

describe("companion tools behind the EchoNexus MCP policy (checkBridge in-process)", () => {
  it("every mapped tool exists and every policy bridge has a status row", () => {
    for (const t of Object.keys(B.TOOL_BRIDGE)) expect(A.TOOLS[t], t).toBeTruthy()
    const st = B.bridgeStatus(Object.keys(A.TOOLS), {})
    expect(st.ok).toBe(true)
    const names = st.rows.map((r) => r.bridge)
    for (const b of ["vault", "filesystem", "git", "sigil2vec", "runpod", "model", "web", "system"]) expect(names).toContain(b)
    expect(st.rows.find((r) => r.bridge === "web")?.status).toBe("RUNNABLE")
    expect(st.rows.find((r) => r.bridge === "vault")?.status).toBe("PARTIAL")
    expect(st.rows.find((r) => r.bridge === "runpod")?.status).toBe("PARTIAL")
  })
  it("filesystem bridge denies paths outside permitted_roots even when the grant is auto", async () => {
    P.setGrant("data.read", "auto")
    const r = await A.submitProposal({ tool: "docs.read", args: { path: "lib/companion-ai/actions.ts" } }, "chat")
    expect(r.status).toBe("refused")
    expect(r.reason).toMatch(/EchoNexus MCP policy denies filesystem.read/)
    expect(r.bridge?.reason).toBe("path_outside_permitted_roots")
  })
  it("permitted bridge action runs under an auto grant", async () => {
    P.setGrant("data.read", "auto")
    const r = await A.submitProposal({ tool: "docs.list", args: { path: "docs" } }, "chat")
    expect(r.bridge?.verdict).toBe("permitted")
    expect(r.status).toBe("done")
  })
  it("approval_required bridge forces a pending action; operator approval is consumed by the policy", async () => {
    P.setGrant("code.write", "ask")
    const r = await A.submitProposal({ tool: "code.commit", args: { message: "x" } }, "chat")
    expect(r.status).toBe("pending")
    expect(r.bridge?.verdict).toBe("approval_required")
    expect(r.bridge?.approvalId).toMatch(/^apr_/)
    const d = await A.decide(r.id, false)
    expect(d?.status).toBe("denied")
  })
  it("decisions land in the hash-chained EchoNexus audit", () => {
    expect(verifyAudit().ok).toBe(true)
    expect(verifyAudit().rows).toBeGreaterThan(0)
  })
})

describe("model registry", () => {
  it("catalog carries Nova picks, the GPT roster and EchoNexus entries", () => {
    const c = C.loadCatalog()
    const tags = c.map((e) => e.tag)
    expect(tags).toContain("huihui_ai/qwen3.5-abliterated:9b")
    expect(tags).toContain("qwen3.8:27b")
    expect(tags).toContain("mistral-small3.2:24b")
    expect(tags).toContain("dolphin-mixtral:8x7b")
    expect(c.some((e) => e.source.includes("echonexus"))).toBe(true)
    expect(c.find((e) => e.tag === "mistral-small3.2:24b")?.capabilities).not.toContain("thinking")
  })
  it("installed vs not pulled + pull commands, abliterated first", async () => {
    const rows = await C.catalogView("http://127.0.0.1:1", { source: "ollama:/api/tags", up: true, models: ["huihui_ai/qwen3-abliterated:14b", "some-local:1b"], caps: { "some-local:1b": ["completion"] }, error: null })
    const q = rows.find((r) => r.tag === "huihui_ai/qwen3-abliterated:14b")!
    expect(q.installed).toBe(true)
    expect(q.pull).toBeNull()
    const g = rows.find((r) => r.tag === "huihui_ai/gemma-4-abliterated:12b")!
    expect(g.installed).toBe(false)
    expect(g.pull).toBe("ollama pull huihui_ai/gemma-4-abliterated:12b")
    expect(rows.find((r) => r.tag === "some-local:1b")?.label).toMatch(/not in catalog/)
    const firstNotPulled = rows.find((r) => !r.installed && r.pull)!
    expect(firstNotPulled.abliterated).toBe(true)
  })
  it("parses an EchoNexus /api/models payload", () => {
    const p = C.parseModelsApi({ models: [{ name: "a:1", present: true, thinking: true }, { name: "b:2", present: false }, "c:3"] })
    expect(p?.models).toEqual(["a:1", "c:3"])
    expect(p?.caps["a:1"]).toContain("thinking")
  })
  it("thinking: /api/show capabilities win; unknown → null (think omitted)", async () => {
    const show = (caps: string[] | null) => (async () => (caps ? new Response(JSON.stringify({ capabilities: caps })) : new Response("no", { status: 404 }))) as unknown as typeof fetch
    expect(await C.thinkingSupport("t-live:1", "http://x", show(["completion", "thinking"]))).toBe(true)
    expect(await C.thinkingSupport("mistral-small3.2:24b", "http://y", show(null))).toBe(false)
    expect(await C.thinkingSupport("unknown-model:7b", "http://z", show(null))).toBeNull()
  })
  it("Ollama body: think only for thinking models, explicit num_ctx", () => {
    const req = { model: "m", messages: [] }
    expect(S.ollamaChatBody(req, { numCtx: 8192, thinking: null, think: false })).not.toHaveProperty("think")
    expect(S.ollamaChatBody(req, { numCtx: 8192, thinking: false, think: true })).not.toHaveProperty("think")
    expect(S.ollamaChatBody(req, { numCtx: 8192, thinking: true, think: false })).toMatchObject({ think: false })
    expect(S.ollamaChatBody(req, { numCtx: 16384, thinking: null, think: false }).options.num_ctx).toBe(16384)
  })
  it("Hermes probe is honest when unreachable and labels tools PARTIAL", async () => {
    const h = await C.probeHermes("http://127.0.0.1:1/v1", (async () => { throw new Error("ECONNREFUSED") }) as unknown as typeof fetch)
    expect(h.reachable).toBe(false)
    expect(h.tools).toBe("PARTIAL")
    const ok = await C.probeHermes("http://h/v1", (async () => new Response(JSON.stringify({ data: [{ id: "hermes-agent" }] }))) as unknown as typeof fetch)
    expect(ok).toMatchObject({ reachable: true, models: ["hermes-agent"] })
  })
})
