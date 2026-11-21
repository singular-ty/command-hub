/**
 * Cymatic layer: standing-wave (Chladni-style) patterns computed from the chord's frequencies.
 *
 * Physics model (Kirchhoff thin plate, simply supported square, documented constants):
 *   D = E h^3 / (12 (1 - nu^2)),  f_mn = (pi/2) sqrt(D / (rho h)) ((m/a)^2 + (n/a)^2)
 *   mode shape  w_mn(x,y) = sin(m pi x) sin(n pi y)   on the unit square.
 * f_mn = f_nm, so for m != n the plate rings the degenerate pair together:
 *   u(x,y) = sin(m pi x) sin(n pi y) + s * sin(n pi x) sin(m pi y),  s = +-1
 * which produces the classic Chladni figures. Each note is mapped to the plate mode whose
 * eigenfrequency is nearest (the detune in cents is reported, never hidden).
 * Different frequencies do not interfere in the time average, so for a chord the energy a grain of
 * sand feels is E(x,y) = sum_k a_k^2 u_k(x,y)^2; sand settles where E is smallest.
 * Nodal lines (u_k = 0) are extracted with marching squares on a cell-centred grid. Nothing here
 * is an image asset: every value is computed from the formulas above.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import crypto from "node:crypto"
import { ByteReader, ByteWriter } from "./bytes"
import { midiToHz, type Tone } from "./tone"

export const PLATE = {
  id: 1,
  name: "steel, simply supported square, 300 mm x 1 mm",
  E: 200e9,
  nu: 0.3,
  rho: 7850,
  h: 0.001,
  a: 0.3,
} as const

export const MAX_MODE_INDEX = 24

export type PlateMode = { m: number; n: number; sign: 1 | -1; amp: number }
export type CymaticSpec = { plateId: number; modes: PlateMode[] }

/** f_mn / (m^2 + n^2): the plate's frequency unit in Hz. */
export function plateUnitHz(p = PLATE): number {
  const D = (p.E * p.h ** 3) / (12 * (1 - p.nu ** 2))
  return (Math.PI / 2) * Math.sqrt(D / (p.rho * p.h)) / (p.a * p.a)
}

export function modeFrequencyHz(m: number, n: number, p = PLATE): number {
  return plateUnitHz(p) * (m * m + n * n)
}

/** Nearest (m, n) with 1 <= m <= n <= MAX_MODE_INDEX; prefers degenerate (m != n) on ties, then smaller m. */
export function nearestMode(freqHz: number, p = PLATE): { m: number; n: number; modeHz: number; detuneCents: number } {
  const k = freqHz / plateUnitHz(p)
  let best = { m: 1, n: 1, err: Infinity }
  for (let m = 1; m <= MAX_MODE_INDEX; m++)
    for (let n = m; n <= MAX_MODE_INDEX; n++) {
      const err = Math.abs(m * m + n * n - k)
      const better = err < best.err - 1e-12 || (Math.abs(err - best.err) <= 1e-12 && best.m === best.n && m !== n)
      if (better) best = { m, n, err }
    }
  const modeHz = modeFrequencyHz(best.m, best.n, p)
  return { m: best.m, n: best.n, modeHz, detuneCents: 1200 * Math.log2(modeHz / freqHz) }
}

export function cymaticFromTone(t: Tone): CymaticSpec {
  const modes: PlateMode[] = t.midi.map((midi, i) => {
    const { m, n } = nearestMode(midiToHz(midi, t.a4Hz))
    // Deterministic sign from pitch class parity; root at full amplitude, others at 0.8.
    return { m, n, sign: (midi % 12) % 2 === 0 ? 1 : -1, amp: i === 0 ? 1 : 0.8 }
  })
  return { plateId: PLATE.id, modes }
}

export function modeField(mode: Pick<PlateMode, "m" | "n" | "sign">, x: number, y: number): number {
  const { m, n, sign } = mode
  const a = Math.sin(m * Math.PI * x) * Math.sin(n * Math.PI * y)
  if (m === n) return a
  return a + sign * Math.sin(n * Math.PI * x) * Math.sin(m * Math.PI * y)
}

export type Segment = [number, number, number, number]

/** Marching squares zero-contour of f on an N x N cell-centred grid over the unit square. */
export function zeroContour(f: (x: number, y: number) => number, N: number): Segment[] {
  const xs = Array.from({ length: N }, (_, i) => (i + 0.5) / N)
  const v: number[][] = xs.map((y) => xs.map((x) => f(x, y)))
  const segs: Segment[] = []
  const lerp = (a: number, b: number, va: number, vb: number) => a + ((b - a) * va) / (va - vb)
  for (let j = 0; j < N - 1; j++)
    for (let i = 0; i < N - 1; i++) {
      const x0 = xs[i], x1 = xs[i + 1], y0 = xs[j], y1 = xs[j + 1]
      const a = v[j][i], b = v[j][i + 1], c = v[j + 1][i + 1], d = v[j + 1][i]
      const pts: Array<[number, number]> = []
      if ((a > 0) !== (b > 0)) pts.push([lerp(x0, x1, a, b), y0])
      if ((b > 0) !== (c > 0)) pts.push([x1, lerp(y0, y1, b, c)])
      if ((c > 0) !== (d > 0)) pts.push([lerp(x1, x0, c, d), y1])
      if ((d > 0) !== (a > 0)) pts.push([x0, lerp(y1, y0, d, a)])
      if (pts.length === 2) segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]])
      else if (pts.length === 4) {
        const center = (a + b + c + d) / 4
        if ((center > 0) === (a > 0)) {
          segs.push([pts[0][0], pts[0][1], pts[1][0], pts[1][1]], [pts[2][0], pts[2][1], pts[3][0], pts[3][1]])
        } else {
          segs.push([pts[0][0], pts[0][1], pts[3][0], pts[3][1]], [pts[1][0], pts[1][1], pts[2][0], pts[2][1]])
        }
      }
    }
  return segs
}

export type CymaticPattern = {
  plate: string
  plateUnitHz: number
  grid: number
  modes: Array<PlateMode & { modeHz: number; noteHz: number; detuneCents: number; nodalSegments: Segment[] }>
  /** Time-averaged energy E normalised to [0,1], row-major, grid x grid. */
  energy: number[]
  /** Fraction of the plate where E < SAND_THRESHOLD (where sand collects). */
  sandFraction: number
  /** 1 = identical under the transform; mean of rot90 / flipX / flipY / transpose. */
  symmetry: { rot90: number; flipX: number; flipY: number; transpose: number; mean: number }
  energySha256: string
}

export const SAND_THRESHOLD = 0.02

function symmetryScore(E: number[], N: number, T: (i: number, j: number) => [number, number]): number {
  let diff = 0, tot = 0
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const [ti, tj] = T(i, j)
      diff += Math.abs(E[j * N + i] - E[tj * N + ti])
      tot += E[j * N + i]
    }
  return tot === 0 ? 1 : Math.max(0, 1 - diff / (2 * tot))
}

export function computePattern(spec: CymaticSpec, tone: Tone, N = 96): CymaticPattern {
  if (spec.plateId !== PLATE.id) throw new Error(`unknown plate ${spec.plateId}`)
  const modes = spec.modes.map((md, i) => {
    const noteHz = midiToHz(tone.midi[i] ?? tone.midi[0], tone.a4Hz)
    const modeHz = modeFrequencyHz(md.m, md.n)
    return {
      ...md,
      modeHz: Number(modeHz.toFixed(3)),
      noteHz: Number(noteHz.toFixed(3)),
      detuneCents: Number((1200 * Math.log2(modeHz / noteHz)).toFixed(1)),
      nodalSegments: zeroContour((x, y) => modeField(md, x, y), N).map((s) => s.map((c) => Number(c.toFixed(4))) as Segment),
    }
  })
  const E = new Array(N * N).fill(0)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = (i + 0.5) / N, y = (j + 0.5) / N
      let e = 0
      for (const md of spec.modes) {
        const u = modeField(md, x, y)
        e += md.amp * md.amp * u * u
      }
      E[j * N + i] = e
    }
  const max = Math.max(...E) || 1
  const energy = E.map((e) => e / max)
  const sandFraction = energy.filter((e) => e < SAND_THRESHOLD).length / energy.length
  const rot90 = symmetryScore(energy, N, (i, j) => [N - 1 - j, i])
  const flipX = symmetryScore(energy, N, (i, j) => [N - 1 - i, j])
  const flipY = symmetryScore(energy, N, (i, j) => [i, N - 1 - j])
  const transpose = symmetryScore(energy, N, (i, j) => [j, i])
  const r4 = (x: number) => Number(x.toFixed(4))
  const quantized = Float32Array.from(energy, (e) => Math.round(e * 1e6) / 1e6)
  return {
    plate: PLATE.name,
    plateUnitHz: Number(plateUnitHz().toFixed(4)),
    grid: N,
    modes,
    energy: energy.map((e) => Number(e.toFixed(4))),
    sandFraction: r4(sandFraction),
    symmetry: { rot90: r4(rot90), flipX: r4(flipX), flipY: r4(flipY), transpose: r4(transpose), mean: r4((rot90 + flipX + flipY + transpose) / 4) },
    energySha256: crypto.createHash("sha256").update(Buffer.from(quantized.buffer)).digest("hex"),
  }
}

export function encodeCymatic(c: CymaticSpec, w = new ByteWriter()): ByteWriter {
  if (c.modes.length < 1 || c.modes.length > 8) throw new Error("cymatic needs 1..8 modes")
  w.u8(c.plateId).u8(c.modes.length)
  for (const md of c.modes) w.u8(md.m).u8(md.n).i8(md.sign).u8(Math.round(md.amp * 255))
  return w
}

export function decodeCymatic(r: ByteReader): CymaticSpec {
  const plateId = r.u8()
  if (plateId !== PLATE.id) throw new Error(`unknown plate ${plateId}`)
  const count = r.u8()
  if (count < 1 || count > 8) throw new Error(`bad mode count ${count}`)
  const modes: PlateMode[] = []
  for (let i = 0; i < count; i++) {
    const m = r.u8(), n = r.u8(), sign = r.i8(), amp = r.u8() / 255
    if (m < 1 || n < 1 || m > MAX_MODE_INDEX || n > MAX_MODE_INDEX) throw new Error("bad mode index")
    if (sign !== 1 && sign !== -1) throw new Error("bad mode sign")
    modes.push({ m, n, sign, amp: Number(amp.toFixed(4)) })
  }
  return { plateId, modes }
}

export function sameCymatic(a: CymaticSpec, b: CymaticSpec): boolean {
  return (
    a.plateId === b.plateId &&
    a.modes.length === b.modes.length &&
    a.modes.every((m, i) => m.m === b.modes[i].m && m.n === b.modes[i].n && m.sign === b.modes[i].sign && Math.abs(m.amp - b.modes[i].amp) < 0.005)
  )
}
