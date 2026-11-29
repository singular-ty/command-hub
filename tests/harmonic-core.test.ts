/**
 * Harmonic Resonance AI phase 1: signature, compiler, spiral memory, baseline, affect, pod gates.
 * Real computation on the deterministic local embedder (lexical, labelled). No network.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import {
  affectFromChroma, centroid, compileGlyphNodes, dftMagnitudes, kindOf, logoformOf, OperatorBaseline, ollamaPod, PodRegistry,
  resonance, segment, signatureOf, spiralPosition, SpiralMemory, termsOf, validateTunnelUrl,
} from "@/lib/harmonic"

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "harm-"))
const env = { ...process.env }
afterEach(() => {
  process.env = { ...env }
})

describe("harmonic signature", () => {
  it("DFT magnitude peaks at the bin of a pure cosine", () => {
    const n = 256
    const v = Array.from({ length: n }, (_, t) => Math.cos((2 * Math.PI * 5 * t) / n))
    const m = dftMagnitudes(v, 16)
    expect(m.indexOf(Math.max(...m)) + 1).toBe(5)
    expect(m[4]).toBeCloseTo(n / 2, 6)
  })
  it("is deterministic, 12-d chroma, 16-bin spectrum, a classified chord", () => {
    const a = signatureOf([0.3, -0.2, 0.9, 0.1, 0.05, 0.4, -0.7, 0.2, 0.0, 0.33, 0.12, -0.5, 0.6], "unit")
    const b = signatureOf([0.3, -0.2, 0.9, 0.1, 0.05, 0.4, -0.7, 0.2, 0.0, 0.33, 0.12, -0.5, 0.6], "unit")
    expect(a).toEqual(b)
    expect(a.chroma).toHaveLength(12)
    expect(a.spectrum).toHaveLength(16)
    expect(a.chord.midi.length).toBeGreaterThanOrEqual(3)
    expect(a.chord.hz.length).toBe(a.chord.midi.length)
  })
  it("self-resonance is 1, every term returned; different embedders are never compared", () => {
    const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    const x = { vector: v, signature: signatureOf(v, "e1") }
    const r = resonance(x, x)
    expect(r.score).toBeCloseTo(1, 4)
    expect([r.vector, r.chroma, r.spectrum].every((t) => Math.abs(t - 1) < 1e-3)).toBe(true)
    expect(r.label).toMatch(/not truth/)
    expect(() => resonance(x, { vector: v, signature: signatureOf(v, "e2") })).toThrow(/embedder mismatch/)
  })
})

describe("glyph-node compiler", () => {
  it("segments sentences, newlines and bullets", () => {
    expect(segment("Build the hub. Is Ollama up?\n- port the memory\n\nDone!")).toEqual(["Build the hub.", "Is Ollama up?", "\u0000LISTport the memory", "Done!"])
  })
  it("kinds, terms and AXIOGLYPH-style logoforms", () => {
    expect(kindOf("Is the pod up?")).toBe("QUESTION")
    expect(kindOf("Deploy the constellation now")).toBe("COMMAND")
    expect(kindOf("The memory is a spiral.")).toBe("STATEMENT")
    expect(termsOf("the spiral memory keeps spiral time and spectral features")).toEqual(["spiral", "memory", "keeps"])
    expect(logoformOf("COMMAND", ["build", "hub", "gateway"])).toBe("[COMMAND/BUILD^HUB,GATEWAY]")
    expect(logoformOf("STATEMENT", [])).toBe("[STATEMENT/VOID]")
  })
  it("compiles nodes with stable ids, embedder id, vectors and signatures", async () => {
    const a = await compileGlyphNodes("Train the local model on my archives. What does drift mean?", localEmbedder)
    const b = await compileGlyphNodes("Train the local model on my archives. What does drift mean?", localEmbedder)
    expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id))
    expect(a.embedderId).toBe("local-hashed-ngram-v1")
    expect(a.nodes.map((n) => n.kind)).toEqual(["COMMAND", "QUESTION"])
    expect(a.nodes[0].vector.length).toBe(256)
    expect(a.nodes[0].signature.embedderId).toBe("local-hashed-ngram-v1")
    expect((await compileGlyphNodes("   ", localEmbedder)).nodes).toEqual([])
  })
})

describe("Fourier spiral memory", () => {
  it("spiral position: angle from time-of-period, radius from age", () => {
    const P = 1000
    expect(spiralPosition(250, 250, P)).toMatchObject({ theta: 1.5708, turnsAgo: 0, x: 0, y: 1 })
    expect(spiralPosition(250, 2250, P).turnsAgo).toBe(2)
  })
  it("recalls the resonant entry first, filters embedders, persists to disk", async () => {
    const file = path.join(tmp(), "spiral.json")
    const mem = new SpiralMemory(file, { periodMs: 86_400_000, halfLifeMs: 86_400_000 })
    const t = Date.now()
    mem.add((await compileGlyphNodes("RunPod pods chain heavy GPU training jobs through a tunnel.", localEmbedder, "memory")).nodes, { atMs: t - 1000 })
    mem.add((await compileGlyphNodes("Sourdough bread needs a long cold proof in the fridge.", localEmbedder, "memory")).nodes, { atMs: t - 1000 })
    const q = (await compileGlyphNodes("chain GPU pods for training", localEmbedder)).nodes
    const v = centroid(q)
    const hits = mem.recall({ vector: v, signature: signatureOf(v, localEmbedder.id) }, { k: 2, nowMs: t })
    expect(hits[0].text).toMatch(/RunPod/)
    expect(hits[0].score).toBeGreaterThan(hits[1].score)
    expect(hits[0].resonance.score).toBeGreaterThan(hits[1].resonance.score)
    expect(hits[0]).toHaveProperty("phase")
    expect(hits[0]).toHaveProperty("recency")
    expect(mem.recall({ vector: v, signature: signatureOf(v, "other-embedder") })).toEqual([])
    const again = new SpiralMemory(file)
    expect(again.size()).toBe(2)
    expect((fs.statSync(file).mode & 0o777).toString(8)).toBe("600")
  })
  it("caps entries and dedupes identical nodes", async () => {
    const mem = new SpiralMemory(null, { maxEntries: 3 })
    const n = (await compileGlyphNodes("one. two. three. four. five.", localEmbedder)).nodes
    mem.add(n)
    mem.add(n)
    expect(mem.size()).toBe(3)
  })
})

describe("operator baseline", () => {
  it("EMA per embedder, counts samples, persists", () => {
    const file = path.join(tmp(), "baseline.json")
    const b = new OperatorBaseline(file, 0.5)
    b.update("e", [1, 0, 0])
    b.update("e", [0, 1, 0])
    const s = b.get("e")!
    expect(s.samples).toBe(2)
    expect(s.vector[0]).toBeCloseTo(s.vector[1], 6)
    expect(new OperatorBaseline(file).get("e")!.samples).toBe(2)
    b.reset()
    expect(b.get("e")).toBeNull()
  })
})

describe("computed affect", () => {
  it("is labelled simulated, felt:false, derived from the chord", () => {
    // C major chroma energy
    const c = new Array(12).fill(0)
    c[0] = 1; c[4] = 0.9; c[7] = 0.8
    const a = affectFromChroma([c])!
    expect(a.felt).toBe(false)
    expect(a.label).toMatch(/SIMULATED FEELING/)
    expect(a.quality).toBe("major triad")
    expect(a.state).toBe("resolved")
    expect(affectFromChroma([])).toBeNull()
  })
})

describe("pod interface gates", () => {
  it("tunnel-only rule", () => {
    expect(validateTunnelUrl("http://127.0.0.1:11434").ok).toBe(true)
    expect(validateTunnelUrl("http://host.docker.internal:11434").ok).toBe(true)
    expect(validateTunnelUrl("http://100.101.1.2:11434").reason).toBe("tailnet")
    expect(validateTunnelUrl("http://box.tail1234.ts.net:11434").reason).toBe("tailnet")
    expect(validateTunnelUrl("http://192.168.1.5:11434").reason).toBe("private_lan")
    expect(validateTunnelUrl("http://8.8.8.8:11434").reason).toBe("public_11434_refused")
    expect(validateTunnelUrl("https://pod.example.com:11434").reason).toBe("public_11434_refused")
    expect(validateTunnelUrl("http://pod.example.com").reason).toBe("public_plain_http_refused")
    expect(validateTunnelUrl("https://abc-11434.proxy.example.net").ok).toBe(true)
    expect(validateTunnelUrl("ftp://x").ok).toBe(false)
    expect(validateTunnelUrl(null).reason).toBe("no_endpoint")
  })
  it("spend gate: free_only default refuses paid and unknown cost; capped needs cap + approval + estimate", () => {
    const reg = new PodRegistry(null)
    reg.register(ollamaPod("free", "free", "pod", () => "http://127.0.0.1:9", 0))
    reg.register(ollamaPod("paid", "paid", "pod", () => "http://127.0.0.1:9", 0.4))
    reg.register(ollamaPod("unknown", "unknown", "pod", () => "http://127.0.0.1:9", null))
    reg.register(ollamaPod("public", "public", "pod", () => "http://8.8.8.8:11434", 0))
    expect(reg.authorize("free").ok).toBe(true)
    expect(reg.authorize("paid").reason).toBe("free_only:paid_provider")
    expect(reg.authorize("unknown").reason).toBe("free_only:unknown_cost")
    expect(reg.authorize("public").reason).toBe("tunnel_rule:public_11434_refused")
    expect(reg.authorize("nope").reason).toBe("unknown_provider")
    process.env.HARMONIC_SPEND_GATE = "capped"
    expect(reg.authorize("paid").reason).toBe("capped:no_cap_set")
    process.env.HARMONIC_SPEND_CAP_USD = "2"
    expect(reg.authorize("paid").reason).toBe("capped:operator_approval_required")
    expect(reg.authorize("paid", { operatorApproved: true }).reason).toBe("capped:estimate_required")
    expect(reg.authorize("paid", { operatorApproved: true, estUsd: 3 }).reason).toBe("capped:over_cap")
    expect(reg.authorize("paid", { operatorApproved: true, estUsd: 1 }).ok).toBe(true)
    reg.recordSpend(1.5)
    expect(reg.authorize("paid", { operatorApproved: true, estUsd: 1 }).reason).toBe("capped:over_cap")
  })
})
