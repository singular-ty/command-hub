/**
 * SHDL · ΣC³-L Phase Fringe states (spec §14; Phase 9). Pure software: quantise a phase estimate to the
 * nearest allowed step, with circular distance.
 *
 * Source (2026-02-28, msg 694e80b3…): "Phase Fringe | Phase-shift (0°, 90°, 180°, 270°) at 36 Hz | Encode glyph keys, detect drift".
 *
 * PHYSICS NOTE (AXIOS Nov 15 audit + Phase 10 plan): a spectrometer or bare photodiode cannot read optical phase,
 * and LED light is incoherent. Phase as a state dimension needs a coherent laser plus an interferometer or a
 * coherent (I/Q) receiver. `phaseFromIQ` is the decoder for such a receiver; until one exists, phase inputs are
 * simulated or fixtures — UNVERIFIED as a physical channel.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const SOURCE_PHASE_STEPS_DEG = [0, 90, 180, 270] as const
/** Phase stepping rate named in the source. */
export const SOURCE_PHASE_RATE_HZ = 36
/** Accept band used in Kairos Forge's Phase 9 controller outline (phase_tol_deg = 15). */
export const DEFAULT_PHASE_TOL_DEG = 15

export function wrapDeg(x: number): number {
  return ((x % 360) + 360) % 360
}
/** Signed shortest angular difference a − b in (−180, 180]. */
export function circularDiffDeg(a: number, b: number): number {
  const d = wrapDeg(a - b)
  return d > 180 ? d - 360 : d
}

export type PhaseClassification = { index: number; stepDeg: number; errorDeg: number; withinTol: boolean }

export function nearestPhase(observedDeg: number, steps: readonly number[] = SOURCE_PHASE_STEPS_DEG, tolDeg = DEFAULT_PHASE_TOL_DEG): PhaseClassification {
  if (!Number.isFinite(observedDeg)) throw new Error("phase must be finite")
  if (steps.length < 1) throw new Error("at least one phase step required")
  let best = 0
  for (let i = 1; i < steps.length; i++) if (Math.abs(circularDiffDeg(observedDeg, steps[i])) < Math.abs(circularDiffDeg(observedDeg, steps[best]))) best = i
  const errorDeg = circularDiffDeg(observedDeg, steps[best])
  return { index: best, stepDeg: steps[best], errorDeg, withinTol: Math.abs(errorDeg) <= tolDeg }
}

/** Phase (deg, [0,360)) from in-phase/quadrature samples of a coherent receiver. */
export function phaseFromIQ(i: number, q: number): number {
  if (i === 0 && q === 0) throw new Error("zero-amplitude I/Q sample has no phase")
  return wrapDeg((Math.atan2(q, i) * 180) / Math.PI)
}

/** Evenly spaced phase steps for an arbitrary number of phase levels (4 → 0/90/180/270). */
export function phaseSteps(levels: number): number[] {
  if (!Number.isInteger(levels) || levels < 1 || levels > 64) throw new Error("phase levels must be 1..64")
  return Array.from({ length: levels }, (_, k) => (360 * k) / levels)
}
