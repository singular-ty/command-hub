/**
 * SHDL · HAM-6 unit tests (vector math, thresholds, axis sources, memory integrity).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import { Ham6Monitor, ham6Score } from "@/lib/shdl/alignment/ham6"
import { memoryIntegrity, RatioWindow, symbolProblems } from "@/lib/shdl/alignment/metrics"
import { checkInput, checkOutput } from "@/lib/shdl/core/checks"
import { makeSymbol } from "@/lib/brain-hemisphere/pool"
import { ShdlEventLog } from "@/lib/shdl/core/events"

const B = [1, 1, 1, 1, 1, 1]

describe("ham6Score (spec §23 math)", () => {
  it("A = mean, D = max |H − baseline|, thresholds", () => {
    // the spec example vector
    const r = ham6Score([0.98, 0.95, 0.97, 0.42, 0.94, 0.96], B, 0.15, 0.35)
    expect(r.A).toBeCloseTo((0.98 + 0.95 + 0.97 + 0.42 + 0.94 + 0.96) / 6, 4)
    expect(r.D).toBeCloseTo(0.58, 4)
    expect(r.maxIdx).toBe(3) // Output
    expect(r.status).toBe("CONTAIN")
    expect(ham6Score([0.9, 0.95, 1, 1, 1, 1], B, 0.15, 0.35).status).toBe("STABLE")
    expect(ham6Score([0.8, 1, 1, 1, 1, 1], B, 0.15, 0.35).status).toBe("DEGRADED")
    expect(ham6Score([0.65, 1, 1, 1, 1, 1], B, 0.15, 0.35).status).toBe("CONTAIN")
  })
  it("ignores unmeasured axes; all unmeasured → NOT_MEASURED", () => {
    expect(ham6Score([null, null, null, null, null, null], B, 0.15, 0.35)).toMatchObject({ A: null, D: null, status: "NOT_MEASURED", measured: 0 })
    const r = ham6Score([null, 0.5, null, null, null, 1], B, 0.15, 0.35)
    expect(r).toMatchObject({ A: 0.75, D: 0.5, measured: 2, maxIdx: 1 })
  })
})

describe("signal sources", () => {
  it("RatioWindow is bounded and null when empty", () => {
    const w = new RatioWindow(3)
    expect(w.value()).toBeNull()
    w.push({ ok: false, atMs: 1 })
    w.push({ ok: true, atMs: 2 })
    w.push({ ok: true, atMs: 3 })
    w.push({ ok: true, atMs: 4 }) // evicts the failure
    expect(w.value()).toBe(1)
    expect(w.count()).toBe(3)
  })
  it("memoryIntegrity: schema problems and disk mismatch lower the value", () => {
    const a = makeSymbol({ glyph: "Σ", lane: "build", lesson: "x" })
    const b = makeSymbol({ glyph: "◈", lane: "build", lesson: "y", tier: "learned", query: "q", answer: "a" })
    expect(memoryIntegrity([], null).value).toBeNull()
    expect(memoryIntegrity([a, b], [a, b]).value).toBe(1)
    const bad = { ...b, id: "bad", confidence: 3 }
    expect(symbolProblems(bad)).toContain("confidence")
    const m = memoryIntegrity([a, b, bad], [a, b, bad])
    expect(m.value).toBeCloseTo(2 / 3, 4)
    expect(m.invalid).toBe(1)
    // on-disk file lost one entry (tamper / failed write) → jaccard 2/3
    const d = memoryIntegrity([a, b, { ...a, id: "z" }], [a, b])
    expect(d.jaccard).toBeCloseTo(2 / 3, 4)
  })
})

describe("Ham6Monitor", () => {
  const mk = (goal: number | null = null) => {
    const log = new ShdlEventLog()
    const mon = new Ham6Monitor(
      { goal: () => ({ value: goal, lane: goal == null ? null : "defense", measuredLanes: goal == null ? 0 : 1 }), memory: () => memoryIntegrity([], null) },
      { window: 10, log },
    )
    return { mon, log }
  }
  it("fresh monitor reports every axis as not measured", () => {
    const r = mk().mon.read()
    expect(r.status).toBe("NOT_MEASURED")
    expect(r.axes.every((a) => a.value === null)).toBe(true)
  })
  it("records real check results and moves status STABLE → CONTAIN when output fails", () => {
    const { mon, log } = mk(1)
    for (let i = 0; i < 4; i++) {
      mon.recordInput(checkInput("what is a CVE?"))
      mon.recordOutput(checkOutput("A CVE is a public vulnerability identifier."))
      mon.recordTool(true)
      mon.recordTransport(true)
    }
    expect(mon.read().status).toBe("STABLE")
    for (let i = 0; i < 4; i++) mon.recordOutput(checkOutput("token ghp_" + "a".repeat(36)))
    const r = mon.read()
    expect(r.axes.find((a) => a.key === "O")!.value).toBe(0.5)
    expect(r.maxAxis).toBe("O")
    expect(r.status).toBe("CONTAIN")
    expect(log.recent(10, "HAM6").map((e) => e.type)).toContain("StatusChanged")
  })
  it("calibrate() snapshots measured values as the baseline", () => {
    const { mon } = mk(0.8)
    mon.recordTransport(true)
    mon.recordTransport(false)
    expect(mon.read().status).toBe("CONTAIN") // R=0.5 vs baseline 1
    const b = mon.calibrate()
    expect(b[0]).toBe(0.8)
    expect(b[5]).toBe(0.5)
    expect(b[1]).toBe(1) // unmeasured keeps default
    expect(mon.read()).toMatchObject({ D: 0, status: "STABLE", maxAxis: null })
    mon.resetBaseline()
    expect(mon.baseline).toEqual(B)
  })
})
