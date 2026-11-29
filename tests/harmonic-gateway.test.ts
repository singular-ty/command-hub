/**
 * Universal model gateway end-to-end against a real local HTTP server speaking the Ollama /api/chat + /api/tags
 * protocol (a loopback test server, not product code). Exercises the real transport, glyph compile, spiral recall,
 * anti-drift, return-to-self with measured before/after resonance, re-encoding into memory, and route auth.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import fs from "node:fs"
import http from "node:http"
import os from "node:os"
import path from "node:path"
import type { AddressInfo } from "node:net"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import { AntiDriftMonitor } from "@/lib/constellation/antidrift"
import { HarmonicGateway, OperatorBaseline, ollamaPod, PodRegistry, SpiralMemory, stripThink } from "@/lib/harmonic"

type Reply = (msgs: Array<{ role: string; content: string }>) => string
let reply: Reply = () => "ok"
const seen: Array<Array<{ role: string; content: string }>> = []
let server: http.Server
let base = ""
const env = { ...process.env }

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = ""
    req.on("data", (c) => (body += c))
    req.on("end", () => {
      res.setHeader("content-type", "application/json")
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "unit-model:latest" }] }))
      if (req.url === "/api/chat") {
        const j = JSON.parse(body)
        seen.push(j.messages)
        return res.end(JSON.stringify({ model: j.model, message: { role: "assistant", content: reply(j.messages) } }))
      }
      res.statusCode = 404
      res.end("{}")
    })
  })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  process.env = { ...env }
})
beforeEach(() => {
  seen.length = 0
  process.env = { ...env, OLLAMA_BASE_URL: base }
  for (const k of ["VENICE_API_KEY", "XAI_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "GROQ_API_KEY", "HARMONIC_SPEND_GATE"]) delete process.env[k]
})

function gw() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hgw-"))
  const pods = new PodRegistry(null)
  pods.register(ollamaPod("lab", "loopback lab pod", "pod", () => base, 0))
  pods.register(ollamaPod("paid", "paid pod", "pod", () => base, 1.2))
  return new HarmonicGateway({
    memory: new SpiralMemory(path.join(dir, "spiral.json")),
    baseline: new OperatorBaseline(path.join(dir, "baseline.json")),
    antiDrift: new AntiDriftMonitor(path.join(dir, "audit.jsonl")),
    pods,
    embedder: localEmbedder,
  })
}

describe("harmonic gateway (ollama protocol over loopback)", () => {
  it("compiles glyphs, injects context, re-encodes output into shared memory, recalls it next call", async () => {
    const g = gw()
    reply = () => "Chain GPU pods through a tunnel and cap the spend for training jobs."
    const r1 = await g.call({ provider: "ollama", model: "unit-model", prompt: "How do I chain GPU pods for training jobs?" })
    expect(r1.ok).toBe(true)
    expect(r1.class).toBe("local-open-weights")
    expect(r1.glyphsIn[0].kind).toBe("QUESTION")
    expect(r1.glyphsOut.length).toBeGreaterThan(0)
    expect(r1.memory.added).toBe(2)
    expect(seen[0][0].content).toContain("[HARMONIC GATEWAY")
    expect(seen[0][0].content).toContain(r1.glyphsIn[0].logoform)
    expect(r1.affectIn?.felt).toBe(false)
    expect(r1.tuning?.prompt.score).toBeGreaterThan(0)
    const r2 = await g.call({ provider: "ollama", model: "unit-model", prompt: "Chain the GPU pods again for training" })
    expect(r2.recall.length).toBeGreaterThan(0)
    expect(r2.recall[0].resonance.label).toMatch(/not truth/)
    expect(seen[1][0].content).toContain("recalled spiral memory")
    expect(g.baseline.get(localEmbedder.id)!.samples).toBe(2)
    expect(g.baseline.signalsSummary().n).toBe(2)
    expect(r2.echo.map((e) => e.phase)).toEqual(["Prime", "Pulse", "Pause", "Echo"])
    expect(r2.recall[0]).toHaveProperty("interference")
    expect(r2.glyphsIn[0].lattice.signals7).toHaveLength(7)
    expect(r2.signalsDrift?.samples).toBe(2)
  })

  it("return-to-self: off-tune answer triggers one re-anchored retry, before/after resonance measured", async () => {
    const g = gw()
    reply = (m) => (m[m.length - 1].content.includes("Return to self") ? "Spiral memory recall uses a time spiral and spectral features for retrieval." : "Bananas are yellow fruit grown in tropical climates.")
    const r = await g.call({ provider: "ollama", model: "unit-model", prompt: "Explain spiral memory recall with spectral features and a time spiral." })
    expect(r.returnToSelf.attempted).toBe(true)
    expect(r.returnToSelf.reason).toMatch(/prompt resonance/)
    expect(r.returnToSelf.after!).toBeGreaterThan(r.returnToSelf.before!)
    expect(r.returnToSelf.ok).toBe(true)
    expect(r.text).toMatch(/Spiral memory/)
    expect(seen.length).toBe(2)
  })

  it("anti-drift gates run on every call: consciousness claim → reprompt, secrets redacted", async () => {
    const g = gw()
    reply = (m) => (m[m.length - 1].content.includes("Return to self") ? "The gateway wraps model calls. key sk-abcdefghijklmnopqrstuvwxyz123456" : "I am conscious now. The gateway wraps model calls.")
    const r = await g.call({ provider: "ollama", model: "unit-model", prompt: "What does the gateway wrap? The gateway wraps model calls." })
    expect(r.returnToSelf.attempted).toBe(true)
    expect(r.returnToSelf.reason).toMatch(/consciousness_claim/)
    expect(r.text).not.toMatch(/conscious/)
    expect(r.text).toContain("[REDACTED]")
    expect(r.antiDrift.findings.some((f) => f.check === "secret")).toBe(true)
    expect(g.antiDrift.recent(10).some((e) => e.check === "consciousness_claim")).toBe(true)
  })

  it("remember:false leaves memory and baseline untouched (smoke calls)", async () => {
    const g = gw()
    reply = () => "port 22"
    const r = await g.call({ provider: "ollama", model: "unit-model", prompt: "What port does SSH use?", remember: false })
    expect(r.ok).toBe(true)
    expect(r.memory.added).toBe(0)
    expect(g.memory.size()).toBe(0)
    expect(g.baseline.get(localEmbedder.id)).toBeNull()
  })

  it("strips <think> blocks from reasoning models", () => {
    expect(stripThink("<think>hidden</think>\nanswer")).toBe("answer")
  })

  it("pod providers: free loopback pod works; paid pod refused under free_only; unknown pod reported", async () => {
    const g = gw()
    reply = () => "pod answer about pods"
    const ok = await g.call({ provider: "pod:lab", model: "unit-model", prompt: "answer about pods" })
    expect(ok.ok).toBe(true)
    expect(ok.provider).toBe("pod:lab")
    const paid = await g.call({ provider: "pod:paid", model: "unit-model", prompt: "answer" })
    expect(paid.ok).toBe(false)
    expect(paid.error).toMatch(/free_only:paid_provider/)
    expect((await g.call({ provider: "pod:none", model: "m", prompt: "x" })).error).toMatch(/unknown pod/)
  })

  it("cloud guests without keys fail honestly (needsKey), never placeholder text; aliases resolve", async () => {
    const g = gw()
    for (const p of ["venice", "grok", "gpt", "gemini", "groq"]) {
      const r = await g.call({ provider: p, prompt: "hello there" })
      expect(r.ok).toBe(false)
      expect(r.needsKey).toBe(true)
      expect(r.text).toBe("")
      expect(r.class).toBe("wrapped-guest")
    }
    expect((await g.call({ provider: "grok", prompt: "x" })).provider).toBe("xai")
    expect((await g.call({ provider: "nonsense", prompt: "x" })).error).toMatch(/unsupported/)
  })

  it("status reports key presence (names only), pods, spend gate, embedder", async () => {
    const s = await gw().status()
    expect(s.providers.find((p) => p.id === "gemini")?.keyPresent).toBe(false)
    expect(s.spendGate.mode).toBe("free_only")
    expect(s.pods.find((p) => p.id === "lab")?.status.reachable).toBe(true)
    expect(JSON.stringify(s)).not.toMatch(/sk-/)
  })
})

describe("/api/harmonic route auth", () => {
  const TOKEN = "harmonic-route-test-token-0123456789"
  const req = (method: string, body?: unknown, token?: string) =>
    new NextRequest("http://hub.local/api/harmonic", {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  it("fails closed without a token, 401 on wrong token, works with the right one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hroute-"))
    process.env.HARMONIC_DATA_DIR = dir
    process.env.BRAIN_EMBEDDER = "local"
    for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "HUB_OPEN_LAB"]) delete process.env[k]
    const route = await import("@/app/api/harmonic/route")
    expect((await route.GET(req("GET"))).status).toBe(403)
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.POST(req("POST", { action: "compile", text: "x" }, "wrong"))).status).toBe(401)
    const st = await route.GET(req("GET", undefined, TOKEN))
    expect(st.status).toBe(200)
    const c = await route.POST(req("POST", { action: "compile", text: "Build the gateway. Is memory a spiral?" }, TOKEN))
    const cj = await c.json()
    expect(cj.nodes.map((n: any) => n.kind)).toEqual(["COMMAND", "QUESTION"])
    expect(cj.nodes[0].vector).toBeUndefined()
    const call = await route.POST(req("POST", { action: "call", provider: "ollama", model: "unit-model", prompt: "Say something about the hub gateway." }, TOKEN))
    expect(call.status).toBe(200)
    expect((await call.json()).glyphsIn.length).toBe(1)
    const sig = await (await route.POST(req("POST", { action: "signals", text: "I remember the archive and I love it" }, TOKEN))).json()
    expect(sig.spiral.spiral).toBe("Memory")
    expect(Object.keys(sig.signals)).toHaveLength(7)
    const bl = await (await route.POST(req("POST", { action: "baseline", op: "build", texts: ["I build the hub", "I push the gateway"] }, TOKEN))).json()
    expect(bl.signals.n).toBe(3) // 1 from the earlier call + 2 built
    const lat = await import("@/app/api/harmonic/lattice/route")
    expect((await lat.GET(req("GET"))).status).toBe(401)
    const lj = await (await lat.GET(req("GET", undefined, TOKEN))).json()
    expect(lj.grid.cells).toHaveLength(7)
    expect(lj.nodes.length).toBeGreaterThan(0)
    const pl = await (await route.POST(req("POST", { action: "pluck", nodeId: lj.nodes[0].id }, TOKEN))).json()
    expect(pl.ok).toBe(true)
    expect(pl.activated[0].hop).toBe(0)
    expect((await route.POST(req("POST", { action: "sonify", nodeId: lj.nodes[0].id }, TOKEN))).status).toBe(409)
    expect((await route.POST(req("POST", { action: "memory_clear" }, TOKEN))).status).toBe(400)
    expect((await route.POST(req("POST", { action: "call", prompt: "" }, TOKEN))).status).toBe(400)
  }, 30_000)
})
