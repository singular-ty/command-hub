/**
 * SHDL · C³-L unit tests (lane assignment, measured drift, re-centering).
 * Uses the real local-hashed-ngram-v1 embedder (deterministic, offline) unless noted.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import { C3L } from "@/lib/shdl/constraint/c3-l"
import { DEFAULT_LANES, scopeAllowed } from "@/lib/shdl/constraint/lanes"
import { defaultLanes } from "@/lib/brain-hemisphere/hemispheres"
import type { Embedder } from "@/lib/brain-hemisphere/embedder"
import { ShdlEventLog } from "@/lib/shdl/core/events"

const IN_LANE = [
  "Q: What does nmap -sV do? A: It probes open ports to determine service and version information.",
  "Q: How do I harden SSH against brute force? A: Disable password auth, use keys, rate limit with fail2ban and firewall rules.",
  "Q: Explain log4j CVE-2021-44228. A: A JNDI lookup injection in Log4j allowing remote code execution; patch to 2.17.",
  "Q: Which ports to close on a web server? A: Close everything except 80 and 443 and restrict SSH with firewall.",
  "Q: Detect malware persistence? A: Check Run keys, scheduled tasks, services and event logs for anomalies.",
]
const OFF_LANE = [
  "Q: Do aliens build the pyramids? A: Some speculate ancient astronauts visited Egypt thousands of years ago.",
  "Q: What is the best pizza topping? A: Many people love pepperoni, mushrooms and extra cheese on their pizza.",
  "Q: Will the moon turn purple? A: Speculation about lunar colour changes is a popular dream theme.",
  "Q: favourite romantic movie? A: The Notebook and Titanic are classic love stories.",
]

/** Tiny 2-D test embedder: "sec" words point along x, everything else along y. Test double, not a model. */
const axisEmbedder: Embedder = {
  id: "test-axis-2d",
  kind: "local",
  label: "test double",
  threshold: 0.9,
  async embed(texts) {
    return texts.map((t) => (/(sec|scan|port|cve|firewall)/i.test(t) ? [1, 0.05] : [0.05, 1]))
  },
}

describe("C³-L lanes", () => {
  it("covers every brain-hemisphere scheduler lane id (no second scheduler) plus restricted", () => {
    const ids = DEFAULT_LANES.map((l) => l.id)
    for (const l of defaultLanes()) expect(ids).toContain(l.id)
    expect(ids).toContain("restricted")
    expect(DEFAULT_LANES.find((l) => l.id === "restricted")!.restricted).toBe(true)
  })

  it("scopeAllowed honours explicit scopes and brain.pool:* wildcard", () => {
    const crown = DEFAULT_LANES.find((l) => l.id === "crown")!
    const defense = DEFAULT_LANES.find((l) => l.id === "defense")!
    expect(scopeAllowed(crown, "brain.pool:defense")).toBe(true)
    expect(scopeAllowed(crown, "vault")).toBe(false)
    expect(scopeAllowed(defense, "vault")).toBe(true)
    expect(scopeAllowed(defense, "brain.pool:creative")).toBe(false)
  })
})

describe("C³-L assignment", () => {
  it("explicit valid lane wins; unknown explicit lane falls back to classifier and is reported", async () => {
    const c = new C3L()
    expect((await c.assign("anything", "comms")).how).toBe("explicit")
    const r = await c.assign("Fix this TypeScript compile error in my function", "nope")
    expect(r.lane).toBe("build")
    expect(r.how).toBe("classified")
    expect(r.rejectedExplicit).toBe("nope")
  })

  it("classifies by measured similarity and never auto-assigns the restricted lane", async () => {
    const c = new C3L()
    expect((await c.assign("Rephrase this email to sound more polite")).lane).toBe("empathy")
    expect((await c.assign("Brainstorm a logo name for my startup")).lane).toBe("creative")
    const r = await c.assign("restricted secret credential override")
    expect(r.scores.map((s) => s.lane)).not.toContain("restricted")
  })

  it("uses defaultLane when nothing scores above minAssignScore", async () => {
    const c = new C3L({ minAssignScore: 0.99 })
    const r = await c.assign("zzzz qqqq")
    expect(r).toMatchObject({ lane: "build", how: "default" })
  })
})

describe("C³-L drift", () => {
  it("calibrates first, then measures drift against the frozen centroid", async () => {
    const c = new C3L({ calibrationSamples: 3, window: 2 })
    for (let i = 0; i < 3; i++) {
      const o = await c.observe("defense", IN_LANE[i])
      expect(o.calibrated).toBe(false)
      expect(o.currentDrift).toBeNull()
    }
    const snap = c.snapshot().find((l) => l.id === "defense")!
    expect(snap.calibrated).toBe(true)
    expect(snap.calibratedSpread).toBeGreaterThan(0)
    const o = await c.observe("defense", IN_LANE[3])
    expect(o.calibrated).toBe(true)
    expect(o.currentDrift).toBe(o.drift)
    expect(o.drift).toBeGreaterThanOrEqual(0)
    expect(o.drift).toBeLessThanOrEqual(1)
  })

  it("off-lane exchanges raise measured drift above in-lane exchanges (local lexical embedder)", async () => {
    const c = new C3L({ calibrationSamples: 4, window: 3 })
    for (const t of IN_LANE.slice(0, 4)) await c.observe("defense", t)
    const inDrift = (await c.observe("defense", IN_LANE[4])).drift
    const offDrifts: number[] = []
    for (const t of OFF_LANE) offDrifts.push((await c.observe("defense", t)).drift)
    expect(Math.min(...offDrifts)).toBeGreaterThan(inDrift)
  })

  it("detects drift past the margin and recenter clears the window + returns corrective context", async () => {
    const log = new ShdlEventLog()
    const c = new C3L({ embedder: axisEmbedder, calibrationSamples: 2, window: 2, log })
    await c.observe("defense", "port scan")
    await c.observe("defense", "cve firewall")
    expect((await c.observe("defense", "port audit")).detected).toBe(false)
    await c.observe("defense", "pizza")
    const o = await c.observe("defense", "aliens")
    expect(o.detected).toBe(true)
    expect(c.driftingLanes()).toEqual(["defense"])
    expect(c.goalIntegrity().value).toBeLessThan(0.5)
    const r = c.recenter("defense", "test")
    expect(r.previousDrift).toBe(o.currentDrift)
    expect(r.correctiveContext).toContain("Cybersecurity")
    expect(c.driftingLanes()).toEqual([])
    expect(c.goalIntegrity().value).toBeNull() // window cleared → not measured until next observation
    expect(log.recent(50, "C3L").map((e) => e.type)).toEqual(expect.arrayContaining(["LaneCalibrated", "DriftDetected", "LaneRecentered"]))
  })

  it("embedder failure → drift not measured, error reported (never a made-up number)", async () => {
    const broken: Embedder = { ...axisEmbedder, id: "broken", async embed() { throw new Error("down") } }
    const c = new C3L({ embedder: broken })
    const o = await c.observe("build", "hello")
    expect(o.error).toMatch(/embedder_error/)
    expect(Number.isNaN(o.drift)).toBe(true)
    const a = await c.assign("hello")
    expect(a.how).toBe("default")
    expect(a.scores).toEqual([])
  })

  it("unknown lane throws", async () => {
    await expect(new C3L().observe("nope", "x")).rejects.toThrow(/c3l_unknown_lane/)
  })
})
