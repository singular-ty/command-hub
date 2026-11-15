/**
 * SHDL · FDCE state machine unit tests. Inputs are scripted HAM-6 readings / drift lists
 * (test doubles for the signals); the state machine itself is the real code.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import { FDCE } from "@/lib/shdl/drift/fdce"
import type { Ham6Reading, Ham6Status } from "@/lib/shdl/alignment/ham6"
import { ShdlEventLog } from "@/lib/shdl/core/events"

function harness() {
  const sig = { status: "STABLE" as Ham6Status, drifting: [] as string[], evidence: 0, recentered: [] as string[] }
  const reading = (): Ham6Reading => ({
    vector: [],
    axes: [],
    A: 1,
    D: sig.status === "STABLE" ? 0 : sig.status === "DEGRADED" ? 0.2 : 0.5,
    maxAxis: sig.status === "STABLE" ? null : "O",
    measuredAxes: 6,
    status: sig.status,
    thresholds: { t1: 0.15, t2: 0.35 },
    atMs: 0,
  })
  const log = new ShdlEventLog()
  const f = new FDCE({
    readHam6: reading,
    driftingLanes: () => sig.drifting,
    recenter: (l) => {
      sig.recentered.push(l)
      sig.drifting = sig.drifting.filter((x) => x !== l)
      return { correctiveContext: `ctx:${l}` }
    },
    evidence: () => sig.evidence,
    recheckSamples: 2,
    log,
  })
  return { f, sig, log }
}

describe("FDCE", () => {
  it("stays NORMAL while signals are stable", () => {
    const { f } = harness()
    expect(f.run()).toEqual([])
    expect(f.state).toBe("NORMAL")
  })

  it("lane drift → isolate → recenter → recheck waits for fresh evidence → release", () => {
    const { f, sig, log } = harness()
    sig.drifting = ["defense"]
    expect(f.run()).toEqual(["DRIFT_DETECTED", "ISOLATE", "RELOAD_ANCHORS", "RECHECK"])
    expect(f.isolatedLanes()).toEqual(["defense"])
    expect(f.learningFrozen("defense")).toBe(true)
    expect(f.learningFrozen("build")).toBe(false)
    expect(sig.recentered).toEqual(["defense"])
    expect(f.correctiveFor("defense")).toBe("ctx:defense")
    expect(f.snapshot().recheck).toEqual({ needed: 2, seen: 0 })
    expect(f.step()).toBe("RECHECK") // no new evidence yet
    sig.evidence += 2
    expect(f.run()).toEqual(["RELEASE", "NORMAL"])
    expect(f.isolatedLanes()).toEqual([])
    expect(f.snapshot().incidents[0]).toMatchObject({ outcome: "released", cause: { lanes: ["defense"] } })
    expect(log.recent(50, "FDCE").length).toBeGreaterThanOrEqual(6)
  })

  it("drift recurring in an isolated lane during RECHECK → HOLD with the lane held", () => {
    const { f, sig } = harness()
    sig.drifting = ["defense"]
    f.run()
    sig.drifting = ["defense"]
    expect(f.step()).toBe("HOLD")
    expect(f.heldLanes()).toEqual(["defense"])
    expect(f.step()).toBe("HOLD") // still drifting
    sig.drifting = []
    expect(f.run()).toEqual(["RELEASE", "NORMAL"])
  })

  it("HAM-6 CONTAIN freezes learning everywhere; unstable recheck → global HOLD; commander release", () => {
    const { f, sig } = harness()
    sig.status = "CONTAIN"
    f.run()
    expect(f.state).toBe("RECHECK")
    expect(f.learningFrozen("anything")).toBe(true)
    sig.evidence += 2
    expect(f.step()).toBe("HOLD")
    expect(f.hold()).toBe(true)
    expect(f.release("commander")).toBe(true)
    expect(f.state).toBe("NORMAL")
    expect(f.hold()).toBe(false)
    expect(f.learningFrozen("anything")).toBe(false)
    expect(f.snapshot().incidents[0].outcome).toBe("commander_release")
    expect(f.release("commander")).toBe(false)
  })

  it("DEGRADED triggers an incident but does not freeze all learning", () => {
    const { f, sig } = harness()
    sig.status = "DEGRADED"
    f.run()
    expect(f.snapshot().learningFrozen).toBe(false)
    sig.status = "STABLE"
    sig.evidence += 5
    expect(f.run()).toEqual(["RELEASE", "NORMAL"])
  })
})
