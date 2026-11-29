/**
 * 7×7 orthogonal resonance lattice: spiral type (symbolic axis) × seven signals (measured axis).
 *   LatticeCoord      { spiral, spiralDist[7], confidence, signals7[7], t }
 *   latticeResonance  max(0, cos(embedding)) × (1 + cos([spiralDist, signals7]_a, [..]_b)) / 2   — symmetric, in [0,1]
 *   signalSpectrum    DFT magnitudes of each signal channel over the last HR_SIGNAL_WINDOW coords (time order)
 *   latticeGrid       cell[i][j] = mean over nodes of spiralDist[i] × signals7[j]  (the 7×7 heatmap)
 * All values computed from stored nodes; no constants stand in for measurements.
 * USER-ORIGINATED (orthogonal Fourier spiral): Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import { classifySpiral, SPIRAL_TYPES, type SpiralType } from "./spiralTypes"
import { signals7, SIGNAL_NAMES } from "./signals7"
import { cos, dftMagnitudes } from "./signature"

export type LatticeCoord = { spiral: SpiralType | "unclassified"; spiralDist: number[]; confidence: number; signals7: number[]; t: number }

export function latticeCoord(text: string, t = Date.now()): LatticeCoord {
  const c = classifySpiral(text)
  return { spiral: c.spiral, spiralDist: c.dist, confidence: c.confidence, signals7: Array.from(signals7(text)), t }
}

const r4 = (x: number) => Math.round(x * 10000) / 10000

export function latticeResonance(a: { vector: number[]; lattice: LatticeCoord }, b: { vector: number[]; lattice: LatticeCoord }) {
  const emb = cos(a.vector, b.vector)
  const la = [...a.lattice.spiralDist, ...a.lattice.signals7]
  const lb = [...b.lattice.spiralDist, ...b.lattice.signals7]
  const zero = (v: number[]) => v.every((x) => x === 0)
  // two all-zero lattice vectors carry no evidence of overlap: treat as neutral 0.5, not as a match
  const latCos = zero(la) || zero(lb) ? 0 : cos(la, lb)
  const overlap = (1 + latCos) / 2
  return { score: r4(Math.max(0, emb) * overlap), embedding: r4(emb), latticeOverlap: r4(overlap) }
}

export function signalWindow(): number {
  const n = Number(process.env.HR_SIGNAL_WINDOW)
  return Number.isFinite(n) && n >= 4 ? Math.min(512, Math.floor(n)) : 32
}

/** Per-signal DFT magnitudes over the last `window` coords (oldest → newest). Bins 1..min(4, window/2). */
export function signalSpectrum(coords: LatticeCoord[], window = signalWindow()) {
  const seq = [...coords].sort((x, y) => x.t - y.t).slice(-window)
  if (seq.length < 4) return { n: seq.length, bins: 0, channels: {} as Record<string, number[]> }
  const bins = Math.min(4, Math.floor(seq.length / 2))
  const channels: Record<string, number[]> = {}
  SIGNAL_NAMES.forEach((name, j) => {
    const x = seq.map((c) => c.signals7[j] ?? 0)
    const mean = x.reduce((a, b) => a + b, 0) / x.length
    channels[name] = dftMagnitudes(x.map((v) => v - mean), bins).map((m) => r4(m / seq.length))
  })
  return { n: seq.length, bins, channels }
}

export function latticeGrid(coords: LatticeCoord[]) {
  const grid = SPIRAL_TYPES.map(() => SIGNAL_NAMES.map(() => 0))
  const counts = SPIRAL_TYPES.map(() => 0)
  for (const c of coords) {
    c.spiralDist.forEach((p, i) => {
      if (p > 0) counts[i]++
      c.signals7.forEach((s, j) => (grid[i][j] += p * s))
    })
  }
  const n = Math.max(1, coords.length)
  return { rows: [...SPIRAL_TYPES], cols: [...SIGNAL_NAMES], cells: grid.map((r) => r.map((v) => r4(v / n))), nodesPerSpiral: counts, nodes: coords.length }
}
