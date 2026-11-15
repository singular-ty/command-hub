/**
 * EchoPulse DSP known-answer tests. Every synthetic input here is a TEST SIGNAL
 * generated in-test with a known answer; none is stored as an observation.
 */
import { describe, it, expect } from "vitest"
import { detectOutliers, fft, findPeaks, hann, mad, median, nextPow2, welchComplex, welchReal, bandEnergy, spectrogramReal } from "@/lib/echopulse/dsp"

function sine(freq: number, fs: number, n: number, amp = 1, phase = 0): Float64Array {
  const x = new Float64Array(n)
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / fs + phase)
  return x
}

describe("fft", () => {
  it("matches a direct DFT on a small TEST SIGNAL", () => {
    const n = 16
    const xr = Float64Array.from({ length: n }, (_, i) => Math.cos(i) + 0.3 * i)
    const re = Float64Array.from(xr)
    const im = new Float64Array(n)
    fft(re, im)
    for (let k = 0; k < n; k++) {
      let sr = 0
      let si = 0
      for (let t = 0; t < n; t++) {
        sr += xr[t] * Math.cos((-2 * Math.PI * k * t) / n)
        si += xr[t] * Math.sin((-2 * Math.PI * k * t) / n)
      }
      expect(re[k]).toBeCloseTo(sr, 9)
      expect(im[k]).toBeCloseTo(si, 9)
    }
  })
  it("rejects non power-of-two lengths", () => {
    expect(() => fft(new Float64Array(6), new Float64Array(6))).toThrow()
    expect(nextPow2(1000)).toBe(1024)
  })
  it("hann window endpoints are 0 and peak is 1", () => {
    const w = hann(9)
    expect(w[0]).toBeCloseTo(0)
    expect(w[8]).toBeCloseTo(0)
    expect(w[4]).toBeCloseTo(1)
  })
})

describe("spectral known answers (TEST SIGNAL)", () => {
  it("finds a 1234.5 Hz sine at 1234.5 Hz (±1 Hz) — off-bin frequency", () => {
    const fs = 48000
    const spec = welchReal(sine(1234.5, fs, fs), fs, 8192)
    const [p] = findPeaks(spec, 1)
    expect(Math.abs(p.frequencyHz - 1234.5)).toBeLessThan(1)
  })
  it("resolves two tones (440 Hz + 3000 Hz) in order of amplitude", () => {
    const fs = 16000
    const a = sine(440, fs, fs, 1)
    const b = sine(3000, fs, fs, 0.25)
    const x = a.map((v, i) => v + b[i])
    const peaks = findPeaks(welchReal(x, fs, 4096), 2, 50)
    expect(Math.abs(peaks[0].frequencyHz - 440)).toBeLessThan(2)
    expect(Math.abs(peaks[1].frequencyHz - 3000)).toBeLessThan(2)
  })
  it("complex baseband tone at +25 kHz offset maps to center + 25 kHz", () => {
    const fs = 1_000_000
    const n = 65536
    const i = new Float64Array(n)
    const q = new Float64Array(n)
    for (let k = 0; k < n; k++) {
      i[k] = Math.cos((2 * Math.PI * 25000 * k) / fs)
      q[k] = Math.sin((2 * Math.PI * 25000 * k) / fs)
    }
    const spec = welchComplex(i, q, fs, 100_000_000, 4096)
    const [p] = findPeaks(spec, 1, 0, false)
    expect(Math.abs(p.frequencyHz - 100_025_000)).toBeLessThan(spec.binHz / 2)
  })
  it("band energy puts a 1 kHz tone in the 500-2000 Hz band", () => {
    const fs = 8000
    const be = bandEnergy(welchReal(sine(1000, fs, fs), fs, 2048), [
      { label: "lo", loHz: 0, hiHz: 500 },
      { label: "mid", loHz: 500, hiHz: 2000 },
      { label: "hi", loHz: 2000, hiHz: 4000 },
    ])
    expect(be[1].fraction).toBeGreaterThan(0.99)
  })
  it("spectrogram tracks a frequency step 500 Hz → 2000 Hz", () => {
    const fs = 8000
    const x = new Float64Array(fs * 2)
    x.set(sine(500, fs, fs), 0)
    x.set(sine(2000, fs, fs), fs)
    const sg = spectrogramReal(x, fs, 512, 256)
    expect(Math.abs(sg.frameDominantHz[2] - 500)).toBeLessThan(fs / 512)
    expect(Math.abs(sg.frameDominantHz[sg.frames - 3] - 2000)).toBeLessThan(fs / 512)
  })
})

describe("robust statistics", () => {
  it("median / MAD", () => {
    expect(median([5, 1, 3])).toBe(3)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(mad([1, 1, 2, 2, 4, 6, 9])).toBe(1)
  })
  it("MAD flags an injected spike and nothing else (TEST SIGNAL)", () => {
    const v = Array.from({ length: 200 }, (_, i) => 10 + Math.sin(i))
    v[137] = 40
    const r = detectOutliers(v)
    expect(r.method).toBe("robust-mad")
    expect(r.hits.map((h) => h.index)).toEqual([137])
  })
  it("falls back to z-score when MAD is zero, and reports it", () => {
    const v = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 50]
    const r = detectOutliers(v)
    expect(r.method).toBe("z-score")
    expect(r.hits[0].index).toBe(12)
  })
  it("returns no hits for fewer than 3 values", () => {
    expect(detectOutliers([1, 100]).hits).toEqual([])
  })
})
