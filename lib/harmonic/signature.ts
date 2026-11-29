/**
 * Harmonic signature + resonance scoring for glyph nodes (Harmonic Resonance AI, phase 1).
 *
 * Everything here is computed from the node's embedding vector — nothing is chosen, played or "felt":
 *   chroma   12 pitch-class energies, chroma[i mod 12] += v[i]^2 (same rule as the Sigil Channel tone layer)
 *   spectrum magnitudes of the first SPECTRUM_BINS DFT bins of the vector (bin 0 dropped), L2-normalised
 *   chord    toneFromVector → analyzeTone (12-TET Hz, interval-class quality, Sethares roughness)
 * resonance(a, b) = wVec·cos(vectors) + wChroma·cos(chroma) + wSpec·cos(spectra), every term returned.
 * A high resonance is a measured similarity — never evidence that a statement is true.
 *
 * USER-ORIGINATED (harmonic resonance AI): Christian Wilford (s3v3n), AI Architect, Founder of
 * Singular/ty Defense Solutions, LLC. CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import { analyzeTone, chromaOf, toneFromVector, type ToneAnalysis } from "@/lib/sigil-channel/encoding/tone"

export const SPECTRUM_BINS = 16
export const RESONANCE_LABEL = "measured cosine/spectral match — similarity, not truth" as const

export type HarmonicSignature = {
  embedderId: string
  dims: number
  chroma: number[]
  spectrum: number[]
  chord: { midi: number[]; hz: number[]; quality: string; roughness: number; roughnessNorm: number; notes: string[] }
}

export type ResonanceWeights = { vector: number; chroma: number; spectrum: number }
export const DEFAULT_WEIGHTS: ResonanceWeights = { vector: 0.5, chroma: 0.25, spectrum: 0.25 }

export type Resonance = {
  score: number
  vector: number
  chroma: number
  spectrum: number
  weights: ResonanceWeights
  label: typeof RESONANCE_LABEL
}

const r4 = (x: number) => Math.round(x * 10000) / 10000

export function l2(v: number[]): number[] {
  let s = 0
  for (const x of v) s += x * x
  const n = Math.sqrt(s)
  return n > 0 ? v.map((x) => x / n) : v.map(() => 0)
}

export function cos(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let d = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return na > 0 && nb > 0 ? d / Math.sqrt(na * nb) : 0
}

/** Magnitudes of DFT bins 1..bins of a real series (plain O(n·bins) DFT; n ≤ a few thousand). */
export function dftMagnitudes(v: number[], bins = SPECTRUM_BINS): number[] {
  const n = v.length
  const out: number[] = []
  for (let k = 1; k <= bins; k++) {
    let re = 0, im = 0
    for (let t = 0; t < n; t++) {
      const a = (-2 * Math.PI * k * t) / n
      re += v[t] * Math.cos(a)
      im += v[t] * Math.sin(a)
    }
    out.push(Math.sqrt(re * re + im * im))
  }
  return out
}

export function signatureOf(vector: number[], embedderId: string): HarmonicSignature {
  if (!vector.length) throw new Error("empty vector")
  const v = l2(vector)
  const tone = toneFromVector(v)
  const a: ToneAnalysis = analyzeTone(tone)
  return {
    embedderId,
    dims: v.length,
    chroma: l2(chromaOf(v)).map(r4),
    spectrum: l2(dftMagnitudes(v)).map(r4),
    chord: {
      midi: tone.midi,
      hz: a.frequenciesHz,
      quality: a.quality,
      roughness: r4(a.roughness),
      roughnessNorm: a.roughnessNorm,
      notes: a.notes,
    },
  }
}

/** Resonance between two signatures of the SAME embedder. Different embedders → error (never compared). */
export function resonance(
  a: { vector: number[]; signature: HarmonicSignature },
  b: { vector: number[]; signature: HarmonicSignature },
  w: ResonanceWeights = DEFAULT_WEIGHTS,
): Resonance {
  if (a.signature.embedderId !== b.signature.embedderId) throw new Error(`embedder mismatch: ${a.signature.embedderId} vs ${b.signature.embedderId}`)
  const vec = cos(a.vector, b.vector)
  const chr = cos(a.signature.chroma, b.signature.chroma)
  const spec = cos(a.signature.spectrum, b.signature.spectrum)
  const tot = w.vector + w.chroma + w.spectrum || 1
  return {
    score: r4((w.vector * vec + w.chroma * chr + w.spectrum * spec) / tot),
    vector: r4(vec),
    chroma: r4(chr),
    spectrum: r4(spec),
    weights: w,
    label: RESONANCE_LABEL,
  }
}
