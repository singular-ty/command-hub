/**
 * Cross-implementation parity: TypeScript EchoPulse peaks vs NumPy/SciPy welch
 * (scripts/echopulse/parity_check.py → tests/fixtures/echopulse/scipy_reference.json).
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { analyzeArtifact } from "@/lib/echopulse"

const F = "tests/fixtures/echopulse/"
const ref = JSON.parse(readFileSync(F + "scipy_reference.json", "utf8"))

describe("TS vs SciPy parity on real files", () => {
  it("DTMF WAV peaks agree within 0.5 Hz", () => {
    const r = analyzeArtifact({ bytes: new Uint8Array(readFileSync(F + "dtmf9.wav")), filename: "dtmf9.wav" })
    expect(r.provenance.sha256).toBe(ref["dtmf9.wav"].sha256)
    const ts = (r.features.peaks as any[]).slice(0, 2).map((p) => p.frequencyHz)
    ref["dtmf9.wav"].peaksHz.forEach((f: number, i: number) => expect(Math.abs(ts[i] - f)).toBeLessThan(0.5))
  })
  it("SigMF IQ top-3 peaks agree within one FFT bin", () => {
    const r = analyzeArtifact({
      bytes: new Uint8Array(readFileSync(F + "slim.sigmf-data")),
      filename: "slim.sigmf-data",
      sigmfMeta: readFileSync(F + "slim.sigmf-meta", "utf8"),
    })
    const binHz = (r.features.fft as any).binHz
    const ts = (r.features.peaks as any[]).slice(0, 3).map((p) => p.frequencyHz)
    ref["slim.sigmf-data"].peaksHz.forEach((f: number, i: number) => expect(Math.abs(ts[i] - f)).toBeLessThan(binHz))
  })
})
