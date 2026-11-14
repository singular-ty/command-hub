/**
 * brain-hemisphere TS port — real unit tests (no network: model client is injected,
 * embedder pinned to the local deterministic one).
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  BrainRuntime,
  chooseOllamaModel,
  fibonacci,
  fibShardSize,
  localEmbed,
  localEmbedder,
  MultiDimPool,
  makeSymbol,
  normalizeQuery,
  phiBackoffMs,
  phaseSnapshot,
  poolKeyOf,
  type ModelClient,
} from "@/lib/brain-hemisphere"

function tmpPool() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain-test-"))
  return path.join(dir, "pool.json")
}

function countingClient(answer = "Use nmap -sV to fingerprint service versions.") {
  const calls: string[] = []
  const client: ModelClient = async (prompt) => {
    calls.push(prompt)
    return { ok: true, state: "model_answer", provider: "test-double", model: "unit", text: answer, latencyMs: 120 }
  }
  return { client, calls }
}

const unavailable: ModelClient = async () => ({
  ok: false,
  state: "model_unavailable",
  provider: "ollama",
  model: null,
  text: "",
  error: "ollama_unreachable",
  latencyMs: 2,
})

describe("PulseMath parity with Kotlin", () => {
  it("fibonacci / shard / phi backoff", () => {
    expect([0, 1, 2, 3, 8, 13].map(fibonacci)).toEqual([0, 1, 1, 2, 21, 233])
    expect(fibShardSize(8, 5, 55)).toBe(21)
    expect(fibShardSize(30)).toBe(144)
    expect(phiBackoffMs(0)).toBe(50)
    expect(phiBackoffMs(3)).toBe(211) // (50 * φ^3).toLong()
    expect(phiBackoffMs(99)).toBe(60000)
  })
  it("phase snapshot is deterministic", () => {
    const a = phaseSnapshot(10, 10, 16)
    expect(a.tick).toBe(10)
    expect(a.phase).toBeCloseTo((2 * Math.PI * 10 * 0.16) % (2 * Math.PI), 12)
    expect(a.fibShard).toBe(fibShardSize(13))
  })
})

describe("MultiDimPool", () => {
  it("bucket key truncates hz*2 and upper-cases like Kotlin", () => {
    expect(poolKeyOf("Build", 10.4, "patch", "patch")).toEqual({ lane: "build", hzBucket: 20, mode: "PATCH", taskClass: "PATCH" })
  })
  it("exact key then lane+mode fallback, depth capped at fib(8)=21", () => {
    const p = new MultiDimPool()
    for (let i = 0; i < 30; i++) p.putForTask(makeSymbol({ glyph: `g${i}`, lane: "build", hz: 10, mode: "PATCH" }), "PATCH")
    expect(p.size()).toBe(21)
    expect(p.lookupWithKind("build", 10, "PATCH", "PATCH")?.kind).toBe("exact_key")
    expect(p.lookupWithKind("build", 3, "PATCH", "PATCH", "g29")?.kind).toBe("lane_mode")
    expect(p.lookup("defense", 10, "PATCH", "PATCH")).toBeNull()
  })
  it("normalizeQuery strips punctuation/case", () => {
    expect(normalizeQuery("  How do I  SCAN ports?! ")).toBe("how do i scan ports")
  })
})

describe("local embedder (lexical, labelled)", () => {
  it("is deterministic, unit-norm, and ranks paraphrases above unrelated text", () => {
    const a = localEmbed("how do I scan open ports on a host")
    expect(localEmbed("how do I scan open ports on a host")).toEqual(a)
    expect(Math.hypot(...a)).toBeCloseTo(1, 9)
    const cos = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0)
    const near = cos(a, localEmbed("how can I scan the open ports on a host?"))
    const far = cos(a, localEmbed("bake sourdough bread at home"))
    expect(near).toBeGreaterThan(localEmbedder.threshold)
    expect(far).toBeLessThan(0.3)
  })
})

describe("BrainRuntime learning loop", () => {
  it("miss → model fallback → write-back → exact hit → semantic hit (model called once)", async () => {
    const { client, calls } = countingClient()
    const rt = new BrainRuntime({ poolPath: null, modelClient: client, embedder: localEmbedder })
    const q = "How do I fingerprint service versions on open ports?"

    const r1 = await rt.ask({ query: q, lane: "defense" })
    expect(r1.badge).toBe("TOKEN_FALLBACK")
    expect(r1.state).toBe("model_answer")
    expect(r1.learned).toBe(true)
    expect(r1.symbol?.source).toBe("model")
    expect(r1.symbol?.verified).toBe(false)

    const r2 = await rt.ask({ query: "how do i fingerprint service versions on open ports", lane: "defense" })
    expect(r2.badge).toBe("SYMBOLIC_FAST")
    expect(r2.match).toBe("exact_query")
    expect(r2.answer).toBe(r1.answer)

    const r3 = await rt.ask({ query: "how can I fingerprint the service versions on open ports?", lane: "defense" })
    expect(r3.badge).toBe("SYMBOLIC_FAST")
    expect(r3.match).toBe("semantic")
    expect(r3.similarity!).toBeGreaterThanOrEqual(localEmbedder.threshold)

    expect(calls.length).toBe(1)
    const m = rt.metrics.snapshot()
    expect(m).toMatchObject({ asks: 3, fallbacks: 1, modelAnswers: 1, writeBacks: 1, exactHits: 1, semanticHits: 1 })
    expect(m.hitRate).toBeCloseTo(2 / 3)
    expect(m.latencySavedMsEstimate).not.toBeNull()
  })

  it("unrelated question below threshold still falls back", async () => {
    const { client, calls } = countingClient()
    const rt = new BrainRuntime({ poolPath: null, modelClient: client, embedder: localEmbedder })
    await rt.ask({ query: "How do I fingerprint service versions on open ports?" })
    const r = await rt.ask({ query: "what is the capital of portugal" })
    expect(r.badge).toBe("TOKEN_FALLBACK")
    expect(calls.length).toBe(2)
  })

  it("model unavailable → honest state, null answer, nothing learned", async () => {
    const rt = new BrainRuntime({ poolPath: null, modelClient: unavailable, embedder: localEmbedder })
    const r = await rt.ask({ query: "anything" })
    expect(r.ok).toBe(false)
    expect(r.state).toBe("model_unavailable")
    expect(r.answer).toBeNull()
    expect(r.learned).toBe(false)
    expect(rt.pool.learnedSize()).toBe(0)
    expect(rt.metrics.snapshot().modelUnavailable).toBe(1)
  })

  it("persists pool + metrics and reloads them in a new runtime", async () => {
    const file = tmpPool()
    const { client, calls } = countingClient("answer-A")
    const a = new BrainRuntime({ poolPath: file, modelClient: client, embedder: localEmbedder })
    await a.ask({ query: "persisted question one" })
    await a.handle({ action: "store_symbol", glyph: "Σ", lane: "build", hz: 10, mode: "PATCH", taskClass: "PATCH" })
    await new Promise((r) => setTimeout(r, 5))
    const b = new BrainRuntime({ poolPath: file, modelClient: client, embedder: localEmbedder })
    const r = await b.ask({ query: "Persisted question one?" })
    expect(r.badge).toBe("SYMBOLIC_FAST")
    expect(r.answer).toBe("answer-A")
    expect(calls.length).toBe(1)
    expect(b.metrics.snapshot().writeBacks).toBe(1)
    expect((await b.handle({ action: "schedule", lane: "build", hz: 10, mode: "PATCH", taskClass: "PATCH", glyph: "Σ" })).badge).toBe("SYMBOLIC_FAST")
    const raw = JSON.parse(fs.readFileSync(file, "utf8"))
    expect(raw.schema).toBe("brain-hemisphere/pool@1")
    expect(raw.lattice_sync).toBe(false)
  })

  it("teach / confirm / forget", async () => {
    const { client } = countingClient("m")
    const rt = new BrainRuntime({ poolPath: null, modelClient: client, embedder: localEmbedder })
    const t = await rt.handle({ action: "teach", query: "operator rule one", symbol: { answer: "always scope first" } })
    expect(t.symbol?.verified).toBe(true)
    const r1 = await rt.ask({ query: "learn this", noLearn: false })
    const c = await rt.handle({ action: "confirm", id: r1.symbol!.id })
    expect(c.symbol?.confidence).toBe(1)
    const f = await rt.handle({ action: "forget", id: r1.symbol!.id })
    expect(f.ok).toBe(true)
    expect(rt.pool.learnedSize()).toBe(1)
  })

  it("smoke action matches Kotlin smoke contract", async () => {
    const rt = new BrainRuntime({ poolPath: null, modelClient: unavailable, embedder: localEmbedder })
    const s = await rt.handle({ action: "smoke" })
    expect(s.ok).toBe(true)
    expect(s.badge).toBe("SYMBOLIC_FAST")
    expect(s.result).toBe("a=post_oo;b=store_symbol;c=pool_hit=SYMBOLIC_FAST;d=pulse+noise")
    expect(s.hold).toBe("HOLD_VYRNA_UNSYNC")
  })

  it("chooseOllamaModel skips embedding-only models", () => {
    expect(chooseOllamaModel(["nomic-embed-text:latest", "qwen2.5:0.5b"])).toBe("qwen2.5:0.5b")
    expect(chooseOllamaModel(["nomic-embed-text:latest"])).toBeNull()
  })
})
