import { describe, expect, it } from "vitest"
import { bumpDeltaT, coherenceFromDeltaT, getLaneState, neutralizeDeltaT, COHERENCE_BASIS } from "@/lib/sigma-lane/lanes"

describe("sigma lane coherence", () => {
  it("is derived from the drift accumulator, not a fixed 0.92", () => {
    neutralizeDeltaT()
    expect(getLaneState().coherence).toBe(1)
    bumpDeltaT(0.25)
    expect(getLaneState().deltaT).toBeCloseTo(0.25)
    expect(getLaneState().coherence).toBe(0.75)
    bumpDeltaT(5)
    expect(getLaneState().coherence).toBe(0)
    neutralizeDeltaT()
    expect(getLaneState().coherence).toBe(1)
    expect(getLaneState().coherence_basis).toBe(COHERENCE_BASIS)
    expect(coherenceFromDeltaT(Number.NaN)).toBe(1)
  })
})
