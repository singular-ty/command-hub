/**
 * SHDL · Photon-Qudit Gate (Phase 10) — software tests.
 * Everything here is CLASSICAL SIMULATION. No optical or quantum hardware is involved; any optical reading
 * below is SIMULATED and is labelled fixture:true when it reaches C³-L.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { execFileSync } from "node:child_process"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  QuditRegister, approxEqual, c, csum, cz, dagger, fourier, identity, isUnitary, kron, matMul, matPow, maxAbsDiff,
  mulberry32, oamBasis, omega, pauliX, pauliZ, phaseGate, scaleMatrix, type Matrix,
} from "@/lib/shdl/photonic/qudit"
import { DEFAULT_RAILS, classifyWavelength, validateRails } from "@/lib/shdl/photonic/lambda-rails"
import { circularDiffDeg, nearestPhase, phaseFromIQ, phaseSteps } from "@/lib/shdl/photonic/phase-state"
import { spectralCheck, toOpticalMessage } from "@/lib/shdl/photonic/spectral-check"
import {
  buildAlphabet, bytesToSymbols, decodeObservation, decodeSigilObservations, digitsPerByte, encodeSigilPacket, encodeSymbol,
  pwmCyclesPerSymbol, simulateChannel, simulateSER, symbolToQudit, symbolsToBytes, symbolsToRegister,
} from "@/lib/shdl/photonic/photon-qudit"
import { C3L } from "@/lib/shdl/constraint/c3-l"
import { validateOpticalMessage } from "@/lib/shdl/constraint/optical"
import { buildPacket, encodePacket } from "@/lib/sigil-channel/encoding/packet"
import { makeGlyph } from "@/lib/sigil-channel/encoding/glyph"

const DS = [2, 3, 4, 5, 7]

describe("qudit gates: unitarity and identities", () => {
  for (const d of DS) {
    it(`d=${d}: X, Z, F, CSUM, CZ and a phase gate are unitary`, () => {
      for (const u of [pauliX(d), pauliZ(d), fourier(d), csum(d), cz(d), phaseGate(Array.from({ length: d }, (_, j) => 0.3 * j * j))]) expect(isUnitary(u)).toBe(true)
    })
    it(`d=${d}: X^d = I and Z^d = I, but no smaller power is I`, () => {
      expect(approxEqual(matPow(pauliX(d), d), identity(d))).toBe(true)
      expect(approxEqual(matPow(pauliZ(d), d), identity(d))).toBe(true)
      for (let p = 1; p < d; p++) {
        expect(approxEqual(matPow(pauliX(d), p), identity(d))).toBe(false)
        expect(approxEqual(matPow(pauliZ(d), p), identity(d))).toBe(false)
      }
    })
    it(`d=${d}: ZX = ω XZ (Weyl commutation)`, () => {
      const X = pauliX(d), Z = pauliZ(d)
      expect(approxEqual(matMul(Z, X), scaleMatrix(matMul(X, Z), omega(d)))).toBe(true)
      expect(approxEqual(matMul(Z, X), matMul(X, Z))).toBe(false)
    })
    it(`d=${d}: F X F† = Z, F² = parity |j⟩→|−j⟩, F⁴ = I`, () => {
      const F = fourier(d)
      expect(approxEqual(matMul(matMul(F, pauliX(d)), dagger(F)), pauliZ(d))).toBe(true)
      const F2 = matMul(F, F)
      for (let j = 0; j < d; j++) for (let k = 0; k < d; k++) expect(Math.hypot(F2[k][j].re - (k === (d - j) % d ? 1 : 0), F2[k][j].im)).toBeLessThan(1e-9)
      expect(approxEqual(matPow(F, 4), identity(d))).toBe(true)
    })
    it(`d=${d}: F maps the Z eigenbasis to the X eigenbasis (X F|j⟩ = ω^{-j} F|j⟩, uniform |⟨k|F|j⟩|²)`, () => {
      const F = fourier(d), X = pauliX(d)
      for (let j = 0; j < d; j++) {
        const reg = new QuditRegister(d, 1, [j]).apply1(F, 0)
        const before = reg.amps.map((a) => ({ ...a }))
        reg.apply1(X, 0)
        const w = omega(d, -j)
        reg.amps.forEach((a, k) => {
          const exp = { re: before[k].re * w.re - before[k].im * w.im, im: before[k].re * w.im + before[k].im * w.re }
          expect(Math.hypot(a.re - exp.re, a.im - exp.im)).toBeLessThan(1e-9)
        })
        before.forEach((a) => expect(a.re * a.re + a.im * a.im).toBeCloseTo(1 / d, 12))
      }
    })
    it(`d=${d}: CSUM = (I⊗F†)·CZ·(I⊗F), CSUM^d = I, CZ^d = I`, () => {
      const I = identity(d), F = fourier(d)
      expect(approxEqual(matMul(matMul(kron(I, dagger(F)), cz(d)), kron(I, F)), csum(d))).toBe(true)
      expect(approxEqual(matPow(csum(d), d), identity(d * d))).toBe(true)
      expect(approxEqual(matPow(cz(d), d), identity(d * d))).toBe(true)
    })
  }
  it("rejects invalid dimensions", () => {
    expect(() => pauliX(1)).toThrow()
    expect(() => fourier(2.5)).toThrow()
  })
  it("OAM labels for d=4 are ℓ = −1, 0, +1, +2 (basis named in the 2026-02-28 source)", () => {
    expect(oamBasis(4)).toEqual([-1, 0, 1, 2])
    expect(oamBasis(3)).toEqual([-1, 0, 1])
  })
})

describe("cross-check against an independent numpy implementation", () => {
  let ref: { numpy: string; gates: Record<string, Record<string, number[][][]>>; identities: Record<string, Record<string, boolean>> } | null = null
  try {
    const out = execFileSync("python3", [path.resolve(__dirname, "../scripts/photon-qudit/numpy_reference.py"), ...DS.map(String)], { encoding: "utf8", timeout: 30_000 })
    ref = JSON.parse(out)
  } catch {
    ref = null
  }
  it.skipIf(!ref)("TS matrices equal numpy matrices to 1e-12 and numpy agrees on every identity", () => {
    const toM = (m: number[][][]): Matrix => m.map((row) => row.map(([re, im]) => c(re, im)))
    for (const d of DS) {
      const g = ref!.gates[String(d)]
      expect(maxAbsDiff(toM(g.X), pauliX(d))).toBeLessThan(1e-12)
      expect(maxAbsDiff(toM(g.Z), pauliZ(d))).toBeLessThan(1e-12)
      expect(maxAbsDiff(toM(g.F), fourier(d))).toBeLessThan(1e-12)
      expect(maxAbsDiff(toM(g.CSUM), csum(d))).toBeLessThan(1e-12)
      expect(maxAbsDiff(toM(g.CZ), cz(d))).toBeLessThan(1e-12)
      expect(Object.values(ref!.identities[String(d)]).every(Boolean)).toBe(true)
    }
  })
})

describe("register: gate application and measurement statistics", () => {
  it("X shifts |j⟩ → |j+1 mod d⟩; apply1/apply2 on a 3-qudit register match the kron construction", () => {
    const d = 3
    const r = new QuditRegister(d, 1, [2]).apply1(pauliX(d), 0)
    expect(r.probabilities()).toEqual([1, 0, 0])
    const rng = mulberry32(7)
    const amps = Array.from({ length: 27 }, () => c(rng() - 0.5, rng() - 0.5))
    const n = Math.sqrt(amps.reduce((s, a) => s + a.re * a.re + a.im * a.im, 0))
    const psi = amps.map((a) => c(a.re / n, a.im / n))
    const I = identity(d), F = fourier(d)
    // F on qudit 1
    const viaReg = QuditRegister.fromAmplitudes(d, 3, psi).apply1(F, 1).amps
    const viaKron = matMul(kron(kron(I, F), I), psi.map((a) => [a]))
    viaReg.forEach((a, i) => expect(Math.hypot(a.re - viaKron[i][0].re, a.im - viaKron[i][0].im)).toBeLessThan(1e-12))
    // CSUM control 0 → target 2 (non-adjacent): build the 27×27 permutation directly
    const viaReg2 = QuditRegister.fromAmplitudes(d, 3, psi).apply2(csum(d), 0, 2).amps
    for (let a = 0; a < d; a++) for (let b = 0; b < d; b++) for (let t = 0; t < d; t++) {
      const src = psi[a * 9 + b * 3 + t], dst = viaReg2[a * 9 + b * 3 + ((t + a) % d)]
      expect(Math.hypot(src.re - dst.re, src.im - dst.im)).toBeLessThan(1e-12)
    }
  })
  it("random circuits preserve the norm", () => {
    const d = 4, rng = mulberry32(42)
    const r = new QuditRegister(d, 3, [1, 2, 3])
    const g1 = [pauliX(d), pauliZ(d), fourier(d), phaseGate([0, 0.4, 1.1, 2.9])]
    for (let i = 0; i < 40; i++) {
      if (rng() < 0.6) r.apply1(g1[Math.floor(rng() * g1.length)], Math.floor(rng() * 3))
      else {
        const a = Math.floor(rng() * 3), b = (a + 1 + Math.floor(rng() * 2)) % 3
        r.apply2(rng() < 0.5 ? csum(d) : cz(d), a, b)
      }
    }
    expect(r.norm()).toBeCloseTo(1, 12)
  })
  it("F|0⟩ measured 40 000 times is uniform (χ² below the 99.9% critical value)", () => {
    for (const d of [3, 4, 5]) {
      const shots = 40_000
      const counts = new QuditRegister(d, 1, [0]).apply1(fourier(d), 0).sample(shots, mulberry32(1000 + d))
      const exp = shots / d
      const chi2 = counts.reduce((s, o) => s + ((o - exp) * (o - exp)) / exp, 0)
      const crit = { 3: 13.82, 4: 16.27, 5: 18.47 }[d]!
      expect(chi2).toBeLessThan(crit)
    }
  })
  it("Born rule on a non-uniform state: frequencies match |amplitude|² within 4σ", () => {
    const d = 4, amps = [c(Math.sqrt(0.5)), c(0, Math.sqrt(0.3)), c(Math.sqrt(0.15)), c(-Math.sqrt(0.05))]
    const shots = 50_000
    const counts = QuditRegister.fromAmplitudes(d, 1, amps).sample(shots, mulberry32(9))
    ;[0.5, 0.3, 0.15, 0.05].forEach((p, i) => expect(Math.abs(counts[i] / shots - p)).toBeLessThan(4 * Math.sqrt((p * (1 - p)) / shots)))
  })
  it("(F⊗I)·CSUM makes Σ|j,j⟩/√d: outcomes always agree and each value is equally likely; measurement collapses", () => {
    const d = 4, rng = mulberry32(5)
    const tally = Array(d).fill(0)
    for (let s = 0; s < 4000; s++) {
      const r = new QuditRegister(d, 2).apply1(fourier(d), 0).apply2(csum(d), 0, 1)
      const a = r.measure(0, rng)
      // after measuring qudit 0, qudit 1 is certain
      expect(r.marginal(1)[a]).toBeCloseTo(1, 12)
      expect(r.measure(1, rng)).toBe(a)
      tally[a]++
    }
    tally.forEach((t) => expect(Math.abs(t / 4000 - 0.25)).toBeLessThan(4 * Math.sqrt(0.25 * 0.75 / 4000)))
  })
  it("CZ (CPF) is invisible in the Z basis but flips F-basis outcomes: (I⊗F†)·CZ·(I⊗F) on |1,0⟩ → |1,1⟩", () => {
    const d = 4
    const r = new QuditRegister(d, 2, [1, 0]).apply1(fourier(d), 1).apply2(cz(d), 0, 1).apply1(dagger(fourier(d)), 1)
    expect(r.measureAll(mulberry32(3))).toEqual([1, 1])
  })
})

describe("λ rails, phase states, Spectral Check", () => {
  it("default rails come from the source (405 suggested + 520/630/850 listed), Δλ tolerance 0.2 nm", () => {
    expect(DEFAULT_RAILS.map((r) => r.nominalNm)).toEqual([405, 520, 630, 850])
    expect(DEFAULT_RAILS.every((r) => r.tolNm === 0.2)).toBe(true)
    expect(() => validateRails(DEFAULT_RAILS)).not.toThrow()
    expect(() => validateRails([{ id: "a", nominalNm: 520, tolNm: 5, origin: "" }, { id: "b", nominalNm: 525, tolNm: 5, origin: "" }])).toThrow(/overlapping/)
  })
  it("classifies an observed peak to the nearest rail with signed Δλ", () => {
    expect(classifyWavelength(520.15)).toMatchObject({ index: 1, withinTol: true })
    const r = classifyWavelength(521)
    expect(r.rail.id).toBe("L2")
    expect(r.deltaNm).toBeCloseTo(1, 9)
    expect(r.withinTol).toBe(false)
  })
  it("phase: nearest of 0/90/180/270 with wrap-around; I/Q phase recovery", () => {
    expect(nearestPhase(350)).toMatchObject({ index: 0, stepDeg: 0, withinTol: true })
    expect(nearestPhase(350).errorDeg).toBeCloseTo(-10, 9)
    expect(nearestPhase(118)).toMatchObject({ index: 1, withinTol: false })
    expect(circularDiffDeg(10, 350)).toBeCloseTo(20, 9)
    expect(phaseFromIQ(0, 1)).toBeCloseTo(90, 9)
    expect(phaseFromIQ(-1, 0)).toBeCloseTo(180, 9)
    expect(phaseSteps(4)).toEqual([0, 90, 180, 270])
  })
  it("spec §16 example: expected 520, observed 521 → Δ 1 nm → drift at 0.2 nm tolerance", () => {
    const r = spectralCheck(DEFAULT_RAILS[1], 521)
    expect(r).toMatchObject({ deltaNm: 1, status: "drift" })
    expect(r.tolUnits).toBeCloseTo(5, 9)
    expect(spectralCheck(DEFAULT_RAILS[1], 520.1).status).toBe("accepted")
  })
  it("a SIMULATED spectral reading becomes a valid C³-L optical message that is always fixture:true", () => {
    const msg = toOpticalMessage({ check: spectralCheck(DEFAULT_RAILS[1], 521), origin: "simulated", nodeId: "SIM-PQG", runId: "sim-1", configSha256: "b".repeat(64), calibratedSpread: 0.5, samples: 10, timestamp: "2026-11-23T07:30:00.000-05:00" })
    expect(msg.fixture).toBe(true)
    expect(validateOpticalMessage(msg)).toMatchObject({ ok: true, hashMethod: "sha256:canonical-compact" })
    // default C³-L refuses simulated data
    expect(new C3L().ingestOptical(msg)).toMatchObject({ ok: false })
    // test instance accepts it but labels it "fixture", never "measured"; excess 5 − 0.5 > margin → detected
    const c3 = new C3L({ acceptFixtures: true })
    const res = c3.ingestOptical(msg)
    expect(res.ok).toBe(true)
    if (res.ok) expect(res.observation).toMatchObject({ source: "fixture", detected: true, excess: 4.5 })
    expect(c3.driftingLanes()).toContain("lambda_tier")
  })
})

describe("Photon-Qudit alphabet Q = (λ, φ, τ, a)", () => {
  it("default alphabet is 4 rails × 4 phases = 16 states (spec §14); adding τ and a multiplies d", () => {
    expect(buildAlphabet().d).toBe(16)
    expect(buildAlphabet({ timeSlots: 2, amplitudes: [0.5, 1] }).d).toBe(64)
    expect(() => buildAlphabet({ amplitudes: [0.5, 0.6] })).toThrow(/overlap/)
    expect(() => buildAlphabet({ phasesDeg: phaseSteps(16) })).toThrow(/overlap/)
  })
  it("every symbol encodes and decodes to itself, verified", () => {
    const alpha = buildAlphabet({ timeSlots: 2, amplitudes: [0.5, 1] })
    for (const s of alpha.symbols) {
      const r = decodeObservation(alpha, s)
      expect(r.k).toBe(s.k)
      expect(r.verified).toBe(true)
    }
  })
  it("out-of-tolerance observation decodes to the nearest state but is NOT verified", () => {
    const alpha = buildAlphabet()
    const s = encodeSymbol(alpha, 6) // L2 / 180°
    const r = decodeObservation(alpha, { ...s, lambdaNm: s.lambdaNm + 0.5, phaseDeg: s.phaseDeg + 30 })
    expect(r.k).toBe(6)
    expect(r.verified).toBe(false)
    expect(r.checks).toMatchObject({ lambda: false, phase: false, slot: true, amplitude: true })
  })
  it("timing: 36 Hz phase stepping and the 108 Hz cross-lock give 3 PWM cycles per symbol", () => {
    expect(pwmCyclesPerSymbol(buildAlphabet())).toBe(3)
  })
  it("bytes ↔ base-d symbols round-trip for d = 2, 3, 4, 16, 64", () => {
    const bytes = new Uint8Array(Array.from({ length: 256 }, (_, i) => i))
    for (const d of [2, 3, 4, 16, 64]) {
      const s = bytesToSymbols(bytes, d)
      expect(s.length).toBe(256 * digitsPerByte(d))
      expect(Array.from(symbolsToBytes(s, d))).toEqual(Array.from(bytes))
    }
    expect(digitsPerByte(16)).toBe(2)
    expect(digitsPerByte(3)).toBe(6)
    expect(() => symbolsToBytes([2, 2, 2, 2, 2, 2], 3)).toThrow(/not a byte/)
  })
  it("a real sigil-channel packet (glyph + tone + cymatic) survives a SIMULATED low-noise λ/φ channel", () => {
    const glyph = makeGlyph({ label: "pqg-test", source: "embed", provider: "test", model: "unit-vector", vector: Array.from({ length: 32 }, (_, i) => Math.sin(i + 1)) })
    const packet = buildPacket(glyph)
    const alpha = buildAlphabet()
    const sent = encodeSigilPacket(alpha, packet)
    const observed = simulateChannel(alpha, sent, { sigmaNm: 0.03, sigmaPhaseDeg: 3 }, mulberry32(11))
    const wire = encodePacket(packet)
    const { packet: back, symbols } = decodeSigilObservations(alpha, observed)
    // every byte of the sigil wire format is recovered exactly from the symbol stream
    expect(Array.from(symbolsToBytes(symbols, alpha.d))).toEqual(Array.from(wire))
    expect(back.glyph.label).toBe("pqg-test")
    expect(back.tone).toEqual(packet.tone)
    expect(back.cymatic).toEqual(packet.cymatic)
    // a corrupted symbol is refused (fail closed)
    observed[5] = { ...observed[5], phaseDeg: observed[5].phaseDeg + 40 }
    expect(() => decodeSigilObservations(alpha, observed)).toThrow(/failed verification/)
  })
  it("SIMULATED symbol error rate rises with noise and with phase levels", () => {
    const n = { sigmaNm: 0.05, sigmaPhaseDeg: 12 }
    const low = simulateSER(buildAlphabet(), { sigmaNm: 0.05, sigmaPhaseDeg: 4 }, 5000, 2)
    const high = simulateSER(buildAlphabet(), n, 5000, 2)
    expect(low.label).toBe("SIMULATED")
    expect(low.ser).toBe(0)
    expect(high.ser).toBeGreaterThan(low.ser)
    const eight = simulateSER(buildAlphabet({ phasesDeg: phaseSteps(8), phaseTolDeg: 10 }), n, 5000, 2)
    expect(eight.d).toBe(32)
    expect(eight.ser).toBeGreaterThan(high.ser)
    expect(high.confusion.flat().reduce((a, b) => a + b, 0)).toBe(5000)
  })
  it("symbols map onto the qudit simulator: X advances the symbol index, F then F† returns it", () => {
    const alpha = buildAlphabet()
    const r = symbolToQudit(alpha, 15).apply1(pauliX(alpha.d), 0)
    expect(r.measureAll(mulberry32(1))).toEqual([0])
    const r2 = symbolsToRegister(alpha, [3, 9]).apply1(fourier(16), 1).apply1(dagger(fourier(16)), 1)
    expect(r2.measureAll(mulberry32(2))).toEqual([3, 9])
  })
})

describe("default measurement randomness", () => {
  it("secureUniform stays in [0,1) and an unseeded F|0⟩ measurement still returns a valid outcome", async () => {
    const { secureUniform } = await import("@/lib/shdl/photonic/qudit")
    for (let i = 0; i < 1000; i++) {
      const u = secureUniform()
      expect(u).toBeGreaterThanOrEqual(0)
      expect(u).toBeLessThan(1)
    }
    const k = new QuditRegister(4, 1, [0]).apply1(fourier(4), 0).measure(0)
    expect([0, 1, 2, 3]).toContain(k)
  })
})
