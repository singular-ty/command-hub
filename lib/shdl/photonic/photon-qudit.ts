/**
 * SHDL · PHOTON-QUDIT GATE (spec §15, §29; Phase 10) — software layer.
 *
 * Spec job: "encode, route, compare, verify, decode multi-state optical symbols" with a qudit-like state
 * Q = (λ, φ, τ, a) and discrete allowed states Q0 … Q(d−1). The spec itself says the practical prototype
 * "does not have to be quantum".
 *
 * This module provides, as honest software:
 *   1. the d-symbol alphabet Q_k = (λ rail, φ step, τ slot, a level) — d = rails × phases × slots × levels
 *      (default 4 rails × 4 phases = 16, spec §14 "4 × 4 = 16");
 *   2. encode / decode / verify: nearest-state decoding per dimension with tolerance checks;
 *   3. byte ↔ base-d symbol streams, wired to the sigil-channel packet ("each rail carries phase-encoded
 *      glyph packets", 2026-02-28 source);
 *   4. a SIMULATED classical channel (Gaussian λ/φ/a noise) to measure symbol error rate vs d in software;
 *   5. a bridge to the qudit state-vector simulator (./qudit.ts): symbol k ↔ basis |k⟩, so X/Z/F/CSUM/CZ can
 *      be run on symbol states in simulation.
 *
 * MATURITY: software = TESTED (vitest). Classical optical link = DESIGNED (Phase 9 rig not built).
 * Quantum qudit behaviour = UNVERIFIED (would need single-photon / coherent-state prep + quantum measurement).
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { DEFAULT_RAILS, classifyWavelength, validateRails, type LambdaRail } from "./lambda-rails"
import { DEFAULT_PHASE_TOL_DEG, SOURCE_PHASE_RATE_HZ, SOURCE_PHASE_STEPS_DEG, circularDiffDeg, nearestPhase } from "./phase-state"
import { QuditRegister, mulberry32 } from "./qudit"
import { encodePacket, decodePacketBytes, type SigilPacket } from "../../sigil-channel/encoding/packet"

export const PHOTON_QUDIT_MATURITY = {
  software: "TESTED — classical simulation and symbol codec (tests/shdl-photon-qudit.test.ts)",
  classicalOpticalLink: "DESIGNED — needs the Phase 9 λ-tier bench rig",
  quantumQudit: "UNVERIFIED MECHANISM — no quantum hardware used",
} as const

/** Cross-Lock from the source: "108 Hz vibrational anchor modulates LED PWM". 108 / 36 = 3 PWM cycles per phase step. */
export const SOURCE_CROSS_LOCK_PWM_HZ = 108

export type QState = { lambdaNm: number; phaseDeg: number; slot: number; amplitude: number }
export type QSymbol = QState & { k: number; rail: string; railIndex: number; phaseIndex: number; ampIndex: number }

export type AlphabetSpec = {
  rails?: LambdaRail[]
  phasesDeg?: readonly number[]
  /** τ: number of discrete time slots per frame (1 = timing unused). */
  timeSlots?: number
  /** a: allowed relative amplitude levels in (0,1]. */
  amplitudes?: number[]
  phaseTolDeg?: number
  ampTol?: number
  symbolRateHz?: number
}

export type Alphabet = {
  d: number
  rails: LambdaRail[]
  phasesDeg: number[]
  timeSlots: number
  amplitudes: number[]
  phaseTolDeg: number
  ampTol: number
  symbolRateHz: number
  symbols: QSymbol[]
}

/** Build the alphabet. Index order: k = ((rail·P + phase)·T + slot)·A + amp. */
export function buildAlphabet(spec: AlphabetSpec = {}): Alphabet {
  const rails = spec.rails ?? DEFAULT_RAILS
  validateRails(rails)
  const phasesDeg = [...(spec.phasesDeg ?? SOURCE_PHASE_STEPS_DEG)]
  const timeSlots = spec.timeSlots ?? 1
  const amplitudes = spec.amplitudes ?? [1]
  if (!Number.isInteger(timeSlots) || timeSlots < 1) throw new Error("timeSlots must be a positive integer")
  if (amplitudes.length < 1 || amplitudes.some((a) => !(a > 0 && a <= 1))) throw new Error("amplitudes must be in (0, 1]")
  if (new Set(phasesDeg.map((p) => ((p % 360) + 360) % 360)).size !== phasesDeg.length) throw new Error("duplicate phase steps")
  const phaseTolDeg = spec.phaseTolDeg ?? DEFAULT_PHASE_TOL_DEG
  const ampTol = spec.ampTol ?? 0.1
  // accept bands must not overlap
  const sortedPh = [...phasesDeg].map((p) => ((p % 360) + 360) % 360).sort((a, b) => a - b)
  for (let i = 0; i < sortedPh.length && sortedPh.length > 1; i++) {
    const gap = i === 0 ? sortedPh[0] + 360 - sortedPh[sortedPh.length - 1] : sortedPh[i] - sortedPh[i - 1]
    if (gap <= 2 * phaseTolDeg) throw new Error("phase accept bands overlap; lower phaseTolDeg or use fewer phases")
  }
  const sortedA = [...amplitudes].sort((a, b) => a - b)
  for (let i = 1; i < sortedA.length; i++) if (sortedA[i] - sortedA[i - 1] <= 2 * ampTol) throw new Error("amplitude accept bands overlap")
  const symbols: QSymbol[] = []
  rails.forEach((r, ri) =>
    phasesDeg.forEach((ph, pi) => {
      for (let t = 0; t < timeSlots; t++)
        amplitudes.forEach((a, ai) => symbols.push({ k: symbols.length, rail: r.id, railIndex: ri, lambdaNm: r.nominalNm, phaseIndex: pi, phaseDeg: ph, slot: t, ampIndex: ai, amplitude: a }))
    }),
  )
  return { d: symbols.length, rails, phasesDeg, timeSlots, amplitudes, phaseTolDeg, ampTol, symbolRateHz: spec.symbolRateHz ?? SOURCE_PHASE_RATE_HZ, symbols }
}

export function encodeSymbol(alpha: Alphabet, k: number): QSymbol {
  if (!Number.isInteger(k) || k < 0 || k >= alpha.d) throw new Error(`symbol ${k} outside alphabet of size ${alpha.d}`)
  return alpha.symbols[k]
}

export type DecodeResult = {
  k: number
  verified: boolean
  checks: { lambda: boolean; phase: boolean; slot: boolean; amplitude: boolean }
  deviation: { deltaNm: number; phaseErrDeg: number; ampErr: number }
}

/** Nearest allowed state per dimension, plus a verify flag (every dimension inside its accept band). */
export function decodeObservation(alpha: Alphabet, obs: QState): DecodeResult {
  const r = classifyWavelength(obs.lambdaNm, alpha.rails)
  const p = nearestPhase(obs.phaseDeg, alpha.phasesDeg, alpha.phaseTolDeg)
  const slot = Math.round(obs.slot)
  const slotOk = Number.isInteger(obs.slot) && slot >= 0 && slot < alpha.timeSlots
  const tIdx = Math.min(alpha.timeSlots - 1, Math.max(0, slot))
  let ai = 0
  for (let i = 1; i < alpha.amplitudes.length; i++) if (Math.abs(obs.amplitude - alpha.amplitudes[i]) < Math.abs(obs.amplitude - alpha.amplitudes[ai])) ai = i
  const ampErr = obs.amplitude - alpha.amplitudes[ai]
  const A = alpha.amplitudes.length, T = alpha.timeSlots, P = alpha.phasesDeg.length
  const k = ((r.index * P + p.index) * T + tIdx) * A + ai
  const checks = { lambda: r.withinTol, phase: p.withinTol, slot: slotOk, amplitude: Math.abs(ampErr) <= alpha.ampTol }
  return { k, verified: checks.lambda && checks.phase && checks.slot && checks.amplitude, checks, deviation: { deltaNm: r.deltaNm, phaseErrDeg: p.errorDeg, ampErr } }
}

/** Start time (s) of the i-th symbol in a stream at the alphabet symbol rate (default 36 Hz from the source). */
export function symbolStartS(alpha: Alphabet, i: number): number {
  return i / alpha.symbolRateHz
}
export function pwmCyclesPerSymbol(alpha: Alphabet, pwmHz = SOURCE_CROSS_LOCK_PWM_HZ): number {
  return pwmHz / alpha.symbolRateHz
}

// ----------------------------------------------------------------------------- bytes ↔ base-d symbols
/** Fixed-width base-d digits per byte (exact for any d ≥ 2). */
export function digitsPerByte(d: number): number {
  if (!Number.isInteger(d) || d < 2) throw new Error("d must be an integer ≥ 2")
  let n = 0
  for (let cap = 1; cap < 256; cap *= d) n++
  return n
}
export function bytesToSymbols(bytes: Uint8Array, d: number): number[] {
  const w = digitsPerByte(d)
  const out: number[] = []
  for (const b of bytes) {
    let v = b
    const ds = Array(w).fill(0)
    for (let i = w - 1; i >= 0; i--) {
      ds[i] = v % d
      v = Math.floor(v / d)
    }
    out.push(...ds)
  }
  return out
}
export function symbolsToBytes(symbols: number[], d: number): Uint8Array {
  const w = digitsPerByte(d)
  if (symbols.length % w !== 0) throw new Error(`symbol stream length ${symbols.length} is not a multiple of ${w}`)
  const out = new Uint8Array(symbols.length / w)
  for (let i = 0; i < out.length; i++) {
    let v = 0
    for (let j = 0; j < w; j++) {
      const s = symbols[i * w + j]
      if (!Number.isInteger(s) || s < 0 || s >= d) throw new Error(`symbol ${s} outside 0..${d - 1}`)
      v = v * d + s
    }
    if (v > 255) throw new Error(`decoded value ${v} is not a byte`)
    out[i] = v
  }
  return out
}

/** Sigil packet (glyph + tone + cymatic, lib/sigil-channel) → Photon-Qudit symbol stream. Encoding only, NOT a cipher. */
export function encodeSigilPacket(alpha: Alphabet, packet: SigilPacket): QSymbol[] {
  return bytesToSymbols(encodePacket(packet), alpha.d).map((k) => encodeSymbol(alpha, k))
}
/** Observed states → decoded sigil packet. Throws if any symbol fails verification (fail closed). */
export function decodeSigilObservations(alpha: Alphabet, observations: QState[]): { packet: SigilPacket; symbols: number[] } {
  const res = observations.map((o) => decodeObservation(alpha, o))
  const bad = res.findIndex((r) => !r.verified)
  if (bad >= 0) throw new Error(`symbol ${bad} failed verification: ${JSON.stringify(res[bad].checks)}`)
  const symbols = res.map((r) => r.k)
  return { packet: decodePacketBytes(symbolsToBytes(symbols, alpha.d)), symbols }
}

// ----------------------------------------------------------------------------- SIMULATED classical channel
export type ChannelNoise = { sigmaNm: number; sigmaPhaseDeg: number; sigmaAmp?: number }

function gaussian(rng: () => number): number {
  let u = 0
  while (u === 0) u = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng())
}

/** SIMULATED observations (Gaussian noise). Output is simulation, never a measurement. */
export function simulateChannel(alpha: Alphabet, sent: QSymbol[], noise: ChannelNoise, rng: () => number): QState[] {
  return sent.map((s) => ({
    lambdaNm: s.lambdaNm + noise.sigmaNm * gaussian(rng),
    phaseDeg: s.phaseDeg + noise.sigmaPhaseDeg * gaussian(rng),
    slot: s.slot,
    amplitude: s.amplitude + (noise.sigmaAmp ?? 0) * gaussian(rng),
  }))
}

export type SimulatedSER = { label: "SIMULATED"; d: number; trials: number; symbolErrors: number; ser: number; unverified: number; confusion: number[][] }

/** Symbol error rate + confusion matrix over `trials` uniformly random symbols (SIMULATED). */
export function simulateSER(alpha: Alphabet, noise: ChannelNoise, trials: number, seed = 1): SimulatedSER {
  const rng = mulberry32(seed)
  const confusion = Array.from({ length: alpha.d }, () => Array(alpha.d).fill(0))
  let errors = 0, unverified = 0
  for (let t = 0; t < trials; t++) {
    const s = alpha.symbols[Math.floor(rng() * alpha.d)]
    const [obs] = simulateChannel(alpha, [s], noise, rng)
    const r = decodeObservation(alpha, obs)
    confusion[s.k][r.k]++
    if (r.k !== s.k) errors++
    if (!r.verified) unverified++
  }
  return { label: "SIMULATED", d: alpha.d, trials, symbolErrors: errors, ser: errors / trials, unverified, confusion }
}

// ----------------------------------------------------------------------------- qudit-simulator bridge
/** Symbol k as the simulated basis state |k⟩ of a single qudit with d = alphabet size. */
export function symbolToQudit(alpha: Alphabet, k: number): QuditRegister {
  encodeSymbol(alpha, k)
  return new QuditRegister(alpha.d, 1, [k])
}
/** Symbols as a product basis state |k0 k1 …⟩. */
export function symbolsToRegister(alpha: Alphabet, ks: number[]): QuditRegister {
  ks.forEach((k) => encodeSymbol(alpha, k))
  return new QuditRegister(alpha.d, ks.length, ks)
}

/** Phase distance helper exported for UI/tests. */
export const phaseDistanceDeg = (a: number, b: number) => Math.abs(circularDiffDeg(a, b))
