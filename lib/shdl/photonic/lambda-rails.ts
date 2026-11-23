/**
 * SHDL · ΣC³-L λ-tier wavelength rails (spec §13; Phase 9). Pure software: rail table + nearest-rail
 * classification of an observed peak wavelength. No optics here — real readings need the Phase 9 rig.
 *
 * Source values (2026-02-28 ChatGPT thread, msg 694e80b3…, see RECOVERY.md):
 *   "Uses discrete wavelength "rails" (e.g., 520 nm, 630 nm, 850 nm)"; extra rails suggested "(e.g., 405 nm & 940 nm)";
 *   Spectral Check "Confirms glyph signature (Δλ < 0.2 nm)".
 * Kairos Forge's Phase 9 parts list (2026-11-15) chose 532/525/639/850 nm sources instead; pass those via `rails`.
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type LambdaRail = {
  id: string
  nominalNm: number
  /** Accept band for the Spectral Check (|Δλ| ≤ tolNm). */
  tolNm: number
  origin: string
}

/** Source tolerance: "Δλ < 0.2 nm" (2026-02-28). Note: LED linewidths are tens of nm; 0.2 nm needs lasers + a fine spectrometer. */
export const SOURCE_TOL_NM = 0.2

/** Default 4 rails (spec §14 uses four rails): the three listed in the source plus the first suggested extra (405 nm). */
export const DEFAULT_RAILS: LambdaRail[] = [
  { id: "L1", nominalNm: 405, tolNm: SOURCE_TOL_NM, origin: "2026-02-28 source: suggested extra rail" },
  { id: "L2", nominalNm: 520, tolNm: SOURCE_TOL_NM, origin: "2026-02-28 source: listed rail" },
  { id: "L3", nominalNm: 630, tolNm: SOURCE_TOL_NM, origin: "2026-02-28 source: listed rail" },
  { id: "L4", nominalNm: 850, tolNm: SOURCE_TOL_NM, origin: "2026-02-28 source: listed rail" },
]

export function validateRails(rails: LambdaRail[]): void {
  if (!Array.isArray(rails) || rails.length < 1) throw new Error("at least one rail required")
  const ids = new Set<string>()
  const sorted = [...rails].sort((a, b) => a.nominalNm - b.nominalNm)
  for (const r of rails) {
    if (!r.id || ids.has(r.id)) throw new Error(`duplicate or empty rail id: ${r.id}`)
    ids.add(r.id)
    if (!(r.nominalNm > 0) || !(r.tolNm > 0)) throw new Error(`rail ${r.id}: nominal and tolerance must be > 0`)
  }
  // accept bands must not overlap, or a peak could be "accepted" on two rails
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i]
    if (a.nominalNm + a.tolNm >= b.nominalNm - b.tolNm) throw new Error(`rails ${a.id} and ${b.id} have overlapping accept bands`)
  }
}

export type RailClassification = { rail: LambdaRail; index: number; deltaNm: number; withinTol: boolean }

/** Nearest rail to an observed peak, with signed Δλ = observed − nominal. */
export function classifyWavelength(observedNm: number, rails: LambdaRail[] = DEFAULT_RAILS): RailClassification {
  if (!Number.isFinite(observedNm)) throw new Error("observed wavelength must be finite")
  let best = 0
  for (let i = 1; i < rails.length; i++) if (Math.abs(observedNm - rails[i].nominalNm) < Math.abs(observedNm - rails[best].nominalNm)) best = i
  const rail = rails[best]
  const deltaNm = observedNm - rail.nominalNm
  return { rail, index: best, deltaNm, withinTol: Math.abs(deltaNm) <= rail.tolNm }
}
