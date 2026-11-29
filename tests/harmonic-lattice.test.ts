/**
 * 7×7 orthogonal lattice (our code): seven signals, spiral types, lattice resonance, interference re-rank,
 * vibration pluck, operator baseline drift (mahalanobis + embedding), Echo Sync phases, sonify, pod ladder.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import {
  classifySpiral, compileGlyphNodes, defaultPodRegistry, EchoLog, interference, latticeCoord, latticeGrid, latticeResonance, mahalanobis, midiFile, OperatorBaseline,
  ollamaPod, phaseForNodeStatus, pluck, PodRegistry, rerank, signalSpectrum, signals7, signalsRecord, wavFile, writeSonification,
} from "@/lib/harmonic"

const env = { ...process.env }
afterEach(() => {
  process.env = { ...env }
})

describe("seven signals (known-text fixtures)", () => {
  it("valence, self-focus, social, temporal, agency, action move the right way", () => {
    const happy = signalsRecord(signals7("I love this, it works great and I am proud"))
    const sad = signalsRecord(signals7("This is broken and terrible, everything failed"))
    expect(happy.valence).toBeGreaterThan(0)
    expect(sad.valence).toBeLessThan(0)
    expect(happy.selfFocus).toBeGreaterThan(sad.selfFocus)
    expect(signalsRecord(signals7("They told you and your team about people")).social).toBeGreaterThan(0.5)
    expect(signalsRecord(signals7("I will build it tomorrow")).temporal).toBeGreaterThan(0)
    expect(signalsRecord(signals7("Yesterday it was finished and we had shipped")).temporal).toBeLessThan(0)
    expect(signalsRecord(signals7("I build and I deploy")).agency).toBe(1)
    expect(signalsRecord(signals7("They forced me, I had to, it was denied")).agency).toBe(-1)
    expect(signalsRecord(signals7("build deploy push merge")).actionRatio).toBe(1)
    expect(signalsRecord(signals7("NOW! urgent!!")).arousal).toBe(1)
    expect(Array.from(signals7(""))).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

describe("spiral types", () => {
  it("classifies by evidence with a distribution and confidence; unclassified when none", () => {
    expect(classifySpiral("I remember the old archive from years ago").spiral).toBe("Memory")
    expect(classifySpiral("map the mesh network layers and connect each node").spiral).toBe("Topological")
    expect(classifySpiral("it is both true and impossible, a paradox").spiral).toBe("Paradoxical")
    const c = classifySpiral("zzz qqq")
    expect(c.spiral).toBe("unclassified")
    expect(c.confidence).toBe(0)
    const d = classifySpiral("remember the network")
    expect(d.dist.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3)
  })
})

describe("lattice resonance + grid + spectrum", () => {
  it("is symmetric and bounded in [0,1]", async () => {
    const [a, b] = (await compileGlyphNodes("I remember the archive. Map the mesh network now!", localEmbedder)).nodes
    const ab = latticeResonance(a, b), ba = latticeResonance(b, a)
    expect(ab.score).toBe(ba.score)
    expect(ab.score).toBeGreaterThanOrEqual(0)
    expect(ab.score).toBeLessThanOrEqual(1)
    expect(latticeResonance(a, a).score).toBeGreaterThan(0.99)
  })
  it("grid cells are computed means; spectrum needs ≥4 nodes", () => {
    const coords = ["I remember the old archive", "map the network layers", "I love it, great!", "I will build the mesh tomorrow"].map((t, i) => latticeCoord(t, i))
    const g = latticeGrid(coords)
    expect(g.cells).toHaveLength(7)
    expect(g.cells[0]).toHaveLength(7)
    expect(g.nodes).toBe(4)
    expect(signalSpectrum(coords.slice(0, 3)).bins).toBe(0)
    const sp = signalSpectrum(coords)
    expect(sp.bins).toBe(2)
    expect(Object.keys(sp.channels)).toHaveLength(7)
  })
})

describe("interference re-rank", () => {
  it("in-phase bands add, opposite bands cancel, breakdown returned", () => {
    const q = [0.8, 0.5, 1, 0.2, 0, 0.5, 0.5]
    expect(interference(q, q).value).toBe(1)
    const opp = interference([1, 0, 1, 0, 0, 1, 0], [-1, 0, -1, 0, 0, -1, 0])
    expect(opp.value).toBe(-1)
    expect(opp.bands).toHaveLength(7)
    expect(interference([0, 0, 0, 0, 0, 0, 0], q).value).toBe(0)
  })
  it("measured on a seeded fixture vs plain score order (result recorded, not assumed)", () => {
    // equal base scores; the affect-matched candidate should rise under interference
    const q = Array.from(signals7("I love this, it works great, I will ship it"))
    const cands = [
      { id: "neg", score: 0.5, signals7: Array.from(signals7("this failed, they forced me, it was broken")) },
      { id: "pos", score: 0.5, signals7: Array.from(signals7("great, I love how it works, we will ship")) },
    ]
    const r = rerank(q, cands)
    expect(r[0].id).toBe("pos")
    expect(r[0].interference.value).toBeGreaterThan(r[1].interference.value)
  })
})

describe("vibration pluck", () => {
  it("energy spreads along resonant edges and decays within hops", async () => {
    const texts = ["GPU pods chain training jobs", "chain GPU pods for training", "training jobs on GPU pods chain", "sourdough bread proofing"]
    const nodes = []
    for (const t of texts) nodes.push(...(await compileGlyphNodes(t, localEmbedder)).nodes)
    const vn = nodes.map((n) => ({ id: n.id, vector: n.vector, lattice: n.lattice, logoform: n.logoform }))
    const r = pluck(vn, vn[0].id, 1, { threshold: 0.2, decay: 0.5, hops: 2 })
    expect(r.ok).toBe(true)
    expect(r.activated[0]).toMatchObject({ id: vn[0].id, energy: 1, hop: 0 })
    expect(r.activated.every((a) => a.hop <= 2)).toBe(true)
    expect(r.activated.every((a) => a.id === vn[0].id || a.energy <= 0.5)).toBe(true)
    expect(r.activated.some((a) => a.id === vn[3].id)).toBe(false)
    expect(pluck(vn, vn[0].id, 1, { threshold: 0.2, decay: 0.5, hops: 0 }).activated).toHaveLength(1)
    expect(pluck(vn, "nope").ok).toBe(false)
  })
})

describe("operator baseline drift (signals mahalanobis + embedding)", () => {
  it("drift rises on off-baseline text", async () => {
    const b = new OperatorBaseline(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hb-")), "b.json"))
    const mine = ["I build the hub and I push it now", "I will deploy the gateway tomorrow", "I fix the mesh and ship it", "I train my local model on my archives", "I chain the pods and I run the jobs", "I map the network and wire it"]
    for (const t of mine) {
      b.updateSignals(t)
      const n = (await compileGlyphNodes(t, localEmbedder)).nodes
      b.update(localEmbedder.id, n[0].vector)
    }
    const near = (await compileGlyphNodes("I deploy the hub and I push the gateway", localEmbedder)).nodes[0]
    const far = (await compileGlyphNodes("They said people were sad yesterday and it was terrible", localEmbedder)).nodes[0]
    const dn = b.drift(near.text, near.vector, localEmbedder.id)
    const df = b.drift(far.text, far.vector, localEmbedder.id)
    expect(dn.samples).toBe(6)
    expect(df.drift!).toBeGreaterThan(dn.drift!)
    expect(df.mahalanobis!).toBeGreaterThan(dn.mahalanobis!)
    expect(mahalanobis([0, 0, 0, 0, 0, 0, 0], { n: 1, mean: new Array(7).fill(0), m2: Array.from({ length: 7 }, () => new Array(7).fill(0)) })).toBeNull()
  })
})

describe("Echo Sync phases + sonify + ladder", () => {
  it("logs Prime→Pulse→Pause→Echo with durations; maps constellation statuses", () => {
    let t = 0
    const log = new EchoLog(() => (t += 5))
    log.enter("Prime"); log.enter("Pulse"); log.enter("Pause"); log.note("rts"); log.enter("Echo")
    const e = log.done()
    expect(e.map((x) => x.phase)).toEqual(["Prime", "Pulse", "Pause", "Echo"])
    expect(e.every((x) => x.ms === 5)).toBe(true)
    expect(e[2].detail).toBe("rts")
    expect(phaseForNodeStatus("pending")).toBe("Prime")
    expect(phaseForNodeStatus("running")).toBe("Pulse")
    expect(phaseForNodeStatus("running", 2)).toBe("Pause")
    expect(phaseForNodeStatus("done")).toBe("Echo")
  })
  it("writes a valid SMF + WAV (EXPERIMENTAL)", () => {
    const m = midiFile([[60, 64, 67]])
    expect(m.subarray(0, 4).toString()).toBe("MThd")
    expect(m.subarray(14, 18).toString()).toBe("MTrk")
    const w = wavFile([[60, 64, 67]], 0.1, 8000)
    expect(w.subarray(0, 4).toString()).toBe("RIFF")
    expect(w.length).toBe(44 + 800 * 2)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "son-"))
    const f = writeSonification("gn_abc123", [[60, 64, 67]], dir)
    expect(fs.existsSync(f.wav) && fs.existsSync(f.mid)).toBe(true)
    expect(() => writeSonification("../x", [[60]], dir)).toThrow()
  })
  it("ladder walks PODS_LADDER, skipping unregistered / gated rungs", async () => {
    const reg = new PodRegistry(null)
    reg.register(ollamaPod("runpod", "rp", "pod", () => "http://127.0.0.1:1", 0.3))
    reg.register(ollamaPod("local-ollama", "local", "local", () => "http://127.0.0.1:1", 0))
    process.env.PODS_LADDER = "prime,runpod,local-ollama"
    expect(reg.ladder()).toEqual([{ rung: "prime", registered: false }, { rung: "runpod", registered: true }, { rung: "local-ollama", registered: true }])
    const r = await reg.pickRung()
    expect(r.rung).toBeNull()
    expect(r.tried.map((t) => t.reason.split(":")[0])).toEqual(["not_registered", "free_only", "unreachable"])
    process.env.SPEND_GATE_MODE = "capped"
    expect(reg.mode()).toBe("capped")
  })
  it("bridges pod-provider rungs listed in PODS_LADDER to the loopback tunnel; unknown cost is refused under free_only", () => {
    process.env.PODS_LADDER = "local-ollama,runpod"
    delete process.env.SPEND_GATE_MODE
    delete process.env.HARMONIC_SPEND_GATE
    const reg = defaultPodRegistry()
    expect(reg.get("runpod")?.ollamaUrl()).toBe("http://127.0.0.1:11435")
    expect(reg.get("vast")).toBeNull()
    expect(reg.authorize("runpod").reason).toBe("free_only:unknown_cost")
  })
})
