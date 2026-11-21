import { describe, it, expect } from "vitest"
import { dbAtHz } from "@/components/hub/harmonic-monitor"

describe("harmonic monitor FFT lookup", () => {
  it("reads the bin nearest the target frequency", () => {
    const spec = new Float32Array(16384).fill(-100)
    // 48 kHz / 32768 → 1.4648 Hz per bin; 432 Hz → bin 295
    spec[295] = -42
    expect(dbAtHz(spec, 48000, 32768, 432)).toBe(-42)
    expect(dbAtHz(spec, 48000, 32768, 108)).toBe(-100)
  })
  it("non-finite bins read as the floor", () => {
    const spec = new Float32Array(8).fill(-Infinity)
    expect(dbAtHz(spec, 8000, 16, 1000)).toBe(-110)
  })
})
