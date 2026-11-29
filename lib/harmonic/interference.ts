/**
 * Interference re-ranking (hope-echo idea, ported): candidates come from spiral-memory recall, then each of the seven
 * signal bands is treated as a wave with amplitude |s| and phase φ = π·(1 − (s+1)/2) for signed bands
 * (valence, agency, temporal ∈ [−1,1]) or φ = π·(1 − s) for unsigned bands ∈ [0,1].
 *   interference = Σ_j a_j cos(φq_j − φc_j) / Σ_j a_j,  a_j = √(|q_j|·|c_j|)   ∈ [−1,1] (0 when no shared amplitude)
 *   final        = base × (0.5 + 0.5 × interference)
 * Per-band terms are returned. Whether this beats plain resonance ranking is MEASURED in tests/README, not assumed.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import { SIGNAL_NAMES } from "./signals7"

const SIGNED = new Set([0, 2, 5])
const r4 = (x: number) => Math.round(x * 10000) / 10000

export function phaseOf(j: number, s: number): number {
  return SIGNED.has(j) ? Math.PI * (1 - (s + 1) / 2) : Math.PI * (1 - s)
}

export function interference(q: number[], c: number[]) {
  let num = 0, den = 0
  const bands = SIGNAL_NAMES.map((name, j) => {
    const a = Math.sqrt(Math.abs(q[j] ?? 0) * Math.abs(c[j] ?? 0))
    const term = a * Math.cos(phaseOf(j, q[j] ?? 0) - phaseOf(j, c[j] ?? 0))
    num += term
    den += a
    return { band: name, amp: r4(a), term: r4(term) }
  })
  return { value: den > 0 ? r4(num / den) : 0, bands }
}

export function rerank<T extends { score: number; signals7?: number[] | null }>(query: number[], candidates: T[]) {
  return candidates
    .map((c) => {
      const inf = c.signals7 ? interference(query, c.signals7) : { value: 0, bands: [] as ReturnType<typeof interference>["bands"] }
      return { ...c, base: c.score, interference: inf, score: r4(c.score * (0.5 + 0.5 * inf.value)) }
    })
    .sort((a, b) => b.score - a.score)
}
