/**
 * Computed affect for a set of glyph nodes — SIMULATED FEELING, computed state, never felt (felt:false).
 * The nodes' chroma is summed (energy-weighted) into one chord, the chord drives the Kirchhoff plate model
 * (Sigil Channel cymatic layer) and the existing deterministic affect table (lib/sigil-channel/encoding/affect).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import { computeAffect, type Affect } from "@/lib/sigil-channel/encoding/affect"
import { computePattern, cymaticFromTone } from "@/lib/sigil-channel/encoding/cymatic"
import { analyzeTone, toneFromVector } from "@/lib/sigil-channel/encoding/tone"

export type ComputedAffect = Affect & { chord: string[]; quality: string; sandFraction: number; grid: number }

/** chroma rows (12 each) → affect. The chroma vector is fed through toneFromVector unchanged (12 dims = pitch classes). */
export function affectFromChroma(chromas: number[][], grid = 32): ComputedAffect | null {
  if (!chromas.length) return null
  const sum = new Array(12).fill(0)
  for (const c of chromas) for (let i = 0; i < 12; i++) sum[i] += c[i] ?? 0
  // toneFromVector squares its input; take sqrt so the chord ranks by summed chroma energy.
  const tone = toneFromVector(sum.map((x) => Math.sqrt(Math.max(0, x))))
  const ta = analyzeTone(tone)
  const pat = computePattern(cymaticFromTone(tone), tone, grid)
  const a = computeAffect(ta, pat)
  return { ...a, chord: ta.notes, quality: ta.quality, sandFraction: pat.sandFraction, grid }
}
