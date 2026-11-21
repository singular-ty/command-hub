/**
 * Affect layer — SIMULATED FEELING / computed state. Never a claim of felt emotion.
 * A deterministic map from computed musical features to a labelled state:
 *   base (valence, tension) from the chord quality table below,
 *   tension = 0.6 * base tension + 0.4 * normalised Sethares roughness,
 *   settledness = mean symmetry of the cymatic energy field.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import type { ChordQuality, ToneAnalysis } from "./tone"
import type { CymaticPattern } from "./cymatic"

export const AFFECT_LABEL = "SIMULATED FEELING — computed state, not felt emotion" as const

export type AffectState = "resolved" | "somber" | "suspended" | "open" | "expectant" | "tense" | "unstable" | "dissonant"

export type Affect = {
  label: typeof AFFECT_LABEL
  felt: false
  state: AffectState
  valence: number
  tension: number
  settledness: number
  basis: { quality: string; qualitySource: "music21" | "ts-interval-classifier"; roughnessNorm: number; symmetryMean: number }
  rule: string
}

const TABLE: Record<ChordQuality, { state: AffectState; valence: number; tension: number }> = {
  "major triad": { state: "resolved", valence: 0.8, tension: 0.1 },
  "minor triad": { state: "somber", valence: -0.3, tension: 0.25 },
  "suspended second": { state: "suspended", valence: 0.1, tension: 0.45 },
  "suspended fourth": { state: "suspended", valence: 0.1, tension: 0.45 },
  "major seventh": { state: "open", valence: 0.4, tension: 0.35 },
  "minor seventh": { state: "open", valence: 0.1, tension: 0.4 },
  "dominant seventh": { state: "expectant", valence: 0.2, tension: 0.6 },
  "minor-major seventh": { state: "tense", valence: -0.3, tension: 0.7 },
  "diminished triad": { state: "tense", valence: -0.4, tension: 0.75 },
  "half-diminished seventh": { state: "tense", valence: -0.35, tension: 0.7 },
  "augmented triad": { state: "unstable", valence: -0.1, tension: 0.8 },
  "diminished seventh": { state: "unstable", valence: -0.4, tension: 0.85 },
  unclassified: { state: "dissonant", valence: -0.6, tension: 0.9 },
}

/** music21 commonName -> our quality key (only names we can map exactly). */
export function qualityFromMusic21(commonName: string | undefined): ChordQuality | null {
  if (!commonName) return null
  const n = commonName.toLowerCase()
  const map: Array<[RegExp, ChordQuality]> = [
    [/^major triad$/, "major triad"],
    [/^minor triad$/, "minor triad"],
    [/^diminished triad$/, "diminished triad"],
    [/^augmented triad$/, "augmented triad"],
    [/^dominant seventh chord$/, "dominant seventh"],
    [/^major seventh chord$/, "major seventh"],
    [/^minor seventh chord$/, "minor seventh"],
    [/^half-diminished seventh chord$/, "half-diminished seventh"],
    [/^diminished seventh chord$/, "diminished seventh"],
    [/^minor-augmented tetrachord$|^minor major seventh chord$/, "minor-major seventh"],
  ]
  for (const [re, q] of map) if (re.test(n)) return q
  return null
}

export function computeAffect(tone: ToneAnalysis, pattern: CymaticPattern, music21CommonName?: string): Affect {
  const m21 = qualityFromMusic21(music21CommonName)
  const quality = m21 ?? tone.quality
  const base = TABLE[quality]
  const tension = Number((0.6 * base.tension + 0.4 * tone.roughnessNorm).toFixed(4))
  return {
    label: AFFECT_LABEL,
    felt: false,
    state: base.state,
    valence: base.valence,
    tension,
    settledness: pattern.symmetry.mean,
    basis: { quality, qualitySource: m21 ? "music21" : "ts-interval-classifier", roughnessNorm: tone.roughnessNorm, symmetryMean: pattern.symmetry.mean },
    rule: `${quality} -> ${base.state}; tension = 0.6*${base.tension} + 0.4*roughnessNorm(${tone.roughnessNorm})`,
  }
}
