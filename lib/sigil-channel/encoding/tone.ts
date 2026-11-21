/**
 * Tone layer: glyph vector -> chord -> exact 12-TET frequencies, plus a pure-TS chord analysis
 * (interval-set quality + Sethares sensory roughness). music21 analysis is separate
 * (./music21.ts) and used when SYMTRAIN_PYTHON has music21; this file never pretends to be it.
 *
 * Chord derivation (deterministic, documented):
 *   chroma[i mod 12] += v[i]^2 over the unit vector; root = strongest pitch class; the chord is the
 *   3 strongest distinct pitch classes, plus a 4th when its energy >= 0.8 x the 3rd's. Voiced from
 *   the root in octave 4 (MIDI 60..71) upward within 12 semitones.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { ByteReader, ByteWriter } from "./bytes"

export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const
export const A4_HZ = 440

export type Tone = {
  /** MIDI note numbers, ascending, root first. */
  midi: number[]
  a4Hz: number
}

export type ToneAnalysis = {
  analyzer: "ts-interval-classifier"
  notes: string[]
  frequenciesHz: number[]
  root: string
  /** Interval set from the root, semitones. */
  intervals: number[]
  quality: ChordQuality
  /** Major/minor triad (the same notion of "consonant" music21's Chord.isConsonant uses for triads). */
  consonantTriad: boolean
  /** Sethares (1993) sensory roughness of the chord with 6 harmonics, 0.88^k amplitudes. */
  roughness: number
  /** roughness / roughness of a semitone cluster on the same root, clipped to [0,1]. */
  roughnessNorm: number
}

export type ChordQuality =
  | "major triad"
  | "minor triad"
  | "diminished triad"
  | "augmented triad"
  | "suspended second"
  | "suspended fourth"
  | "dominant seventh"
  | "major seventh"
  | "minor seventh"
  | "half-diminished seventh"
  | "diminished seventh"
  | "minor-major seventh"
  | "unclassified"

export function midiToHz(m: number, a4Hz = A4_HZ): number {
  return a4Hz * Math.pow(2, (m - 69) / 12)
}

export function noteName(m: number): string {
  return `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`
}

export function chromaOf(v: number[]): number[] {
  const c = new Array(12).fill(0)
  for (let i = 0; i < v.length; i++) c[i % 12] += v[i] * v[i]
  return c
}

export function toneFromVector(v: number[], a4Hz = A4_HZ): Tone {
  const chroma = chromaOf(v)
  const order = chroma
    .map((e, pc) => ({ e, pc }))
    .sort((a, b) => b.e - a.e || a.pc - b.pc)
  const picked = order.slice(0, 3)
  if (order[3] && order[3].e >= 0.8 * order[2].e && order[3].e > 0) picked.push(order[3])
  const root = picked[0].pc
  const rootMidi = 60 + root
  const midi = picked.map(({ pc }) => rootMidi + ((pc - root + 12) % 12)).sort((a, b) => a - b)
  return { midi, a4Hz }
}

const QUALITY_TABLE: Array<[string, ChordQuality]> = [
  ["0,4,7", "major triad"],
  ["0,3,7", "minor triad"],
  ["0,3,6", "diminished triad"],
  ["0,4,8", "augmented triad"],
  ["0,4,7,10", "dominant seventh"],
  ["0,4,7,11", "major seventh"],
  ["0,3,7,10", "minor seventh"],
  ["0,3,6,10", "half-diminished seventh"],
  ["0,3,6,9", "diminished seventh"],
  ["0,3,7,11", "minor-major seventh"],
  ["0,2,7", "suspended second"],
  ["0,5,7", "suspended fourth"],
]

/** Classify by interval set; tries every chord tone as root, preferring the bass (lowest note). */
export function classify(midi: number[]): { quality: ChordQuality; rootMidi: number; intervals: number[] } {
  const pcs = [...new Set(midi.map((m) => ((m % 12) + 12) % 12))]
  const bass = Math.min(...midi)
  const candidates = [bass, ...midi.filter((m) => m !== bass)]
  for (const r of candidates) {
    for (const [key, quality] of QUALITY_TABLE) {
      const iv = pcs.map((pc) => (pc - (r % 12) + 12) % 12).sort((a, b) => a - b)
      if (iv.join(",") === key) return { quality, rootMidi: r, intervals: iv }
    }
  }
  const iv = pcs.map((pc) => (pc - (bass % 12) + 12) % 12).sort((a, b) => a - b)
  return { quality: "unclassified", rootMidi: bass, intervals: iv }
}

// Sethares 1993 constants
const DSTAR = 0.24, S1 = 0.0207, S2 = 18.96, B1 = 3.51, B2 = 5.75
const HARMONICS = 6
const DECAY = 0.88

function pairDissonance(f1: number, f2: number, a1: number, a2: number): number {
  const fmin = Math.min(f1, f2)
  const s = DSTAR / (S1 * fmin + S2)
  const df = Math.abs(f2 - f1)
  return a1 * a2 * (Math.exp(-B1 * s * df) - Math.exp(-B2 * s * df))
}

export function roughness(freqs: number[]): number {
  const partials: Array<[number, number]> = []
  for (const f of freqs) for (let k = 1; k <= HARMONICS; k++) partials.push([f * k, Math.pow(DECAY, k - 1)])
  let d = 0
  for (let i = 0; i < partials.length; i++)
    for (let j = i + 1; j < partials.length; j++) d += pairDissonance(partials[i][0], partials[j][0], partials[i][1], partials[j][1])
  return d
}

export function analyzeTone(t: Tone): ToneAnalysis {
  const frequenciesHz = t.midi.map((m) => midiToHz(m, t.a4Hz))
  const { quality, rootMidi, intervals } = classify(t.midi)
  const r = roughness(frequenciesHz)
  const lo = Math.min(...t.midi)
  const ref = roughness(Array.from({ length: Math.max(3, t.midi.length) }, (_, i) => midiToHz(lo + i, t.a4Hz)))
  return {
    analyzer: "ts-interval-classifier",
    notes: t.midi.map(noteName),
    frequenciesHz: frequenciesHz.map((f) => Number(f.toFixed(4))),
    root: NOTE_NAMES[rootMidi % 12],
    intervals,
    quality,
    consonantTriad: quality === "major triad" || quality === "minor triad",
    roughness: Number(r.toFixed(6)),
    roughnessNorm: Number(Math.min(1, r / ref).toFixed(4)),
  }
}

export function encodeTone(t: Tone, w = new ByteWriter()): ByteWriter {
  if (t.midi.length < 1 || t.midi.length > 8) throw new Error("tone needs 1..8 notes")
  w.u8(t.midi.length).u16(Math.round(t.a4Hz * 10))
  for (const m of t.midi) w.u8(m)
  return w
}

export function decodeTone(r: ByteReader): Tone {
  const n = r.u8()
  if (n < 1 || n > 8) throw new Error(`bad tone note count ${n}`)
  const a4Hz = r.u16() / 10
  if (a4Hz < 380 || a4Hz > 480) throw new Error(`bad tuning reference ${a4Hz}`)
  const midi: number[] = []
  for (let i = 0; i < n; i++) {
    const m = r.u8()
    if (m > 127) throw new Error("bad MIDI note")
    midi.push(m)
  }
  return { midi, a4Hz }
}

export function sameTone(a: Tone, b: Tone): boolean {
  return a.a4Hz === b.a4Hz && a.midi.length === b.midi.length && a.midi.every((m, i) => m === b.midi[i])
}
