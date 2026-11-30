/**
 * Companion harmonic sigil — the live state behind the /companion header sigil, the "Mark Star" anchors and the
 * 3D constellation. Every number here is computed from the turn the companion just finished; nothing is a constant
 * standing in for a measurement. Formulas + provenance: docs/progress/COMPANION_SIGIL.md.
 *
 *  cymatic   chord (affect.chord, e.g. [D4,E4,F4,C5]) → MIDI → cymaticFromTone → computePattern(grid 32): the same
 *            Kirchhoff-plate sand model the computed affect used (sandFraction matches affect.sandFraction).
 *  waveform  the chord's note frequencies (Hz) and plate-mode amplitudes (root 1.0, others 0.8).
 *  spiral    recalled spiral-memory hits at θ = 2π·((atMs mod P)/P), r = 1 + turnsAgo (lib/harmonic/spiral.ts).
 *  lattice   7×7 grid (spiral type × seven signals) of the reply's glyph nodes (latticeGrid); the cell is
 *            argmax |cell| (row-major on ties); all-zero grid → no cell (unclassified), never a guessed cell.
 *  lane      C³-L (lib/shdl/constraint/c3-l.ts) on the local lexical embedder: assign(prompt), then
 *            observe(lane, prompt + reply) → drift = 1 − cos(observation, frozen lane centroid).
 * SIMULATED FEELING: affect is computed state, never felt. Personas/frequencies are design language, not auth.
 * HOLD_VYRNA_UNSYNC. USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import { latticeGrid, type LatticeCoord } from "@/lib/harmonic/lattice"
import { spiralPosition } from "@/lib/harmonic/spiral"
import { SPIRAL_TYPES } from "@/lib/harmonic/spiralTypes"
import { SIGNAL_NAMES } from "@/lib/harmonic/signals7"
import { computePattern, cymaticFromTone } from "@/lib/sigil-channel/encoding/cymatic"
import { NOTE_NAMES, A4_HZ } from "@/lib/sigil-channel/encoding/tone"
import { C3L } from "@/lib/shdl/constraint/c3-l"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"
import { readSigilStateDoc, writeSigilStateDoc, SIGIL_STATE_SCHEMA, type DriftReference } from "./anchors"

export const SIGIL_SCHEMA = "companion.sigil/v1" as const
export const SIGIL_GRID = 32
export const SIGIL_DISPLAY_GRID = 96

const r3 = (x: number) => Math.round(x * 1000) / 1000
const r4 = (x: number) => Math.round(x * 10000) / 10000

export type SigilAffect = {
  label: string
  felt: false
  state: string
  valence: number
  tension: number
  settledness: number
  quality: string
  roughnessNorm: number | null
  symmetryMean: number | null
  sandFraction: number
}

export type LatticeCell = { row: number; col: number; spiral: string; signal: string; value: number }

export type SigilState = {
  schema: typeof SIGIL_SCHEMA
  at: number
  model: string | null
  affect: SigilAffect | null
  chord: string[]
  frequenciesHz: number[]
  amplitudes: number[]
  /** frequency of the highest-amplitude plate mode (the chord root, amp 1.0) */
  dominantHz: number | null
  cymatic: { grid: number; energy: number[]; sandFraction: number; symmetryMean: number; modes: Array<{ m: number; n: number; noteHz: number; modeHz: number; detuneCents: number }> } | null
  /** same chord and plate model at 96×96 for the expanded panel (display only; affect uses the 32-grid values) */
  display: { grid: number; energy: number[]; sandFraction: number } | null
  spiral: { periodMs: number; now: { theta: number; x: number; y: number }; points: Array<{ logoform: string; score: number; atMs: number; theta: number; turnsAgo: number; x: number; y: number }> }
  lattice: { rows: string[]; cols: string[]; cells: number[][]; cell: LatticeCell | null; nodes: number; vector14: number[] }
  lane: {
    layer: "C³-L"
    id: string
    index: number
    how: string
    score: number | null
    drift: number | null
    calibrated: boolean
    currentDrift: number | null
    calibratedSpread: number | null
    excess: number | null
    detected: boolean
    samples: number
    calibrationSamples: number
    embedder: string
  } | null
  glyphsIn: string[]
  glyphsOut: string[]
  resonance: { promptVector: number | null; returnToSelf: { attempted: boolean; ok: boolean | null } }
  baselineDrift: number | null
  labels: { affect: string; resonance: string; lattice: string; lane: string; hold: "HOLD_VYRNA_UNSYNC" }
}

/** "C#4" → 61. Returns null for anything that is not a note name we emit (lib/sigil-channel/encoding/tone noteName). */
export function noteToMidi(name: string): number | null {
  const m = /^([A-G]#?)(-?\d+)$/.exec(String(name).trim())
  if (!m) return null
  const pc = (NOTE_NAMES as readonly string[]).indexOf(m[1])
  if (pc < 0) return null
  return (Number(m[2]) + 1) * 12 + pc
}

/** Chord → cymatic pattern + waveform parameters. Empty/unparseable chord → null pattern (shown as "no chord"). */
export function cymaticFromChord(chord: string[], grid = SIGIL_GRID) {
  const midi = chord.map(noteToMidi).filter((x): x is number => x != null)
  if (!midi.length || midi.length !== chord.length) return null
  const tone = { midi, a4Hz: A4_HZ }
  const spec = cymaticFromTone(tone)
  const pat = computePattern(spec, tone, grid)
  return {
    grid,
    energy: pat.energy.map(r3),
    sandFraction: pat.sandFraction,
    symmetryMean: pat.symmetry.mean,
    modes: pat.modes.map((md) => ({ m: md.m, n: md.n, noteHz: md.noteHz, modeHz: md.modeHz, detuneCents: md.detuneCents })),
    amplitudes: spec.modes.map((md) => md.amp),
  }
}

/**
 * 7×7 orthogonal lattice projection. grid[i][j] = mean over the reply's glyph nodes of spiralDist[i] × signals7[j]
 * (latticeGrid). cell = argmax |grid[i][j]|, first in row-major order on ties. All-zero grid → null.
 * vector14 = [mean spiralDist (7), mean signals7 (7)] — the same 14-d lattice vector latticeResonance compares.
 */
export function latticeProjection(coords: LatticeCoord[]) {
  const g = latticeGrid(coords)
  let best: LatticeCell | null = null
  for (let i = 0; i < 7; i++)
    for (let j = 0; j < 7; j++) {
      const v = g.cells[i][j]
      if (v !== 0 && (!best || Math.abs(v) > Math.abs(best.value))) best = { row: i, col: j, spiral: SPIRAL_TYPES[i], signal: SIGNAL_NAMES[j], value: v }
    }
  const n = Math.max(1, coords.length)
  const sd = new Array(7).fill(0), s7 = new Array(7).fill(0)
  for (const c of coords) for (let k = 0; k < 7; k++) {
    sd[k] += c.spiralDist[k] ?? 0
    s7[k] += c.signals7[k] ?? 0
  }
  return { rows: g.rows as string[], cols: g.cols as string[], cells: g.cells, cell: best, nodes: g.nodes, vector14: [...sd, ...s7].map((v) => r4(v / n)) }
}

/** Return-to-self distance between two 14-d lattice vectors: (1 − cos) / 2 ∈ [0,1]; null if either is all-zero. */
export function latticeDistance(a: number[], b: number[]): number | null {
  if (a.length !== b.length || !a.length) return null
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (!na || !nb) return null
  return r4((1 - dot / Math.sqrt(na * nb)) / 2)
}

// ------------------------------------------------------------------ C³-L lane tracker (in-memory, per process)
export type RecallInjection = { anchorId: string; name: string; glyphs: string[]; lane: string | null; cell: string | null; affect: string | null; memories: string[]; setAt: number }
type Holder = { c3l: C3L; latest: SigilState | null; latestReply: string | null; reference: DriftReference | null; recall: RecallInjection | null; integrityError: string | null; restoredLanes: number }
const G = globalThis as unknown as { __companionSigil?: Holder }

/** Boot: restore the persisted header state (encrypted, fail-closed). An unreadable store locks persistence. */
function holder(): Holder {
  if (!G.__companionSigil) {
    const h: Holder = { c3l: new C3L({ embedder: localEmbedder }), latest: null, latestReply: null, reference: null, recall: null, integrityError: null, restoredLanes: 0 }
    try {
      const doc = readSigilStateDoc()
      if (doc) {
        h.latest = doc.latest
        h.latestReply = doc.latestReply
        h.reference = doc.reference
        h.recall = (doc.recall as RecallInjection | null) ?? null
        h.restoredLanes = h.c3l.restoreCalibration(doc.c3l as Parameters<C3L["restoreCalibration"]>[0])
        if (h.reference?.baselineKey && h.reference.baselineText) reRegisterBaseline(h.reference.baselineKey, h.reference.baselineText)
      }
    } catch (e) {
      h.integrityError = e instanceof Error ? e.message : String(e)
    }
    G.__companionSigil = h
  }
  return G.__companionSigil
}

function reRegisterBaseline(key: string, text: string) {
  import("@/lib/constellation")
    .then(({ getConstellationService }) => getConstellationService().antiDrift.acceptBaseline(key, text))
    .catch(() => undefined)
}

/** Persist the header state. Never writes while the store is unreadable (fail closed). */
export function persistSigilState(): { ok: boolean; error: string | null } {
  const h = holder()
  if (h.integrityError) return { ok: false, error: h.integrityError }
  try {
    writeSigilStateDoc({ schema: SIGIL_STATE_SCHEMA, savedAt: Date.now(), latest: h.latest, latestReply: h.latestReply, c3l: h.c3l.calibrationSnapshot(), reference: h.reference, recall: h.recall })
    return { ok: true, error: null }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
export function sigilIntegrityError(): string | null {
  return holder().integrityError
}
export function sigilRestoredLanes(): number {
  return holder().restoredLanes
}
export function getDriftReference(): DriftReference | null {
  return holder().reference
}
export function setDriftReference(r: DriftReference | null) {
  holder().reference = r
  if (r?.baselineKey && r.baselineText) reRegisterBaseline(r.baselineKey, r.baselineText)
  return persistSigilState()
}
export function getRecallInjection(): RecallInjection | null {
  return holder().recall
}
export function setRecallInjection(r: RecallInjection | null) {
  holder().recall = r
  return persistSigilState()
}
export function resetSigilForTests() {
  G.__companionSigil = undefined
}

export async function laneState(prompt: string, reply: string, c3l = holder().c3l): Promise<SigilState["lane"]> {
  try {
    const a = await c3l.assign(prompt)
    const o = await c3l.observe(a.lane, `${prompt}\n${reply}`)
    const top = a.scores.find((s) => s.lane === a.lane)
    return {
      layer: "C³-L",
      id: a.lane,
      index: c3l.laneIds().indexOf(a.lane),
      how: a.how,
      score: top ? top.score : null,
      drift: Number.isFinite(o.drift) ? o.drift : null,
      calibrated: o.calibrated,
      currentDrift: o.currentDrift,
      calibratedSpread: o.calibratedSpread,
      excess: o.excess,
      detected: o.detected,
      samples: o.samples,
      calibrationSamples: c3l.calibrationSamples,
      embedder: c3l.embedderId,
    }
  } catch {
    return null
  }
}

type GlyphBrief = { logoform: string; lattice?: LatticeCoord | null }
type RecallBrief = { logoform: string; score: number; atMs: number; spiral?: { theta: number; turnsAgo: number; x: number; y: number } }
type AffectLike = { label?: string; state?: string; valence?: number; tension?: number; settledness?: number; chord?: string[]; quality?: string; sandFraction?: number; basis?: { roughnessNorm?: number; symmetryMean?: number } } | null

export type SigilInput = {
  at?: number
  model: string | null
  prompt: string
  reply: string
  affect: AffectLike
  glyphsIn: GlyphBrief[]
  glyphsOut: GlyphBrief[]
  recall: RecallBrief[]
  periodMs: number
  promptResonance?: number | null
  returnToSelf?: { attempted: boolean; ok: boolean | null } | null
  baselineDrift?: number | null
}

export async function buildSigilState(inp: SigilInput, c3l?: C3L): Promise<SigilState> {
  const at = inp.at ?? Date.now()
  const a = inp.affect
  const chord = Array.isArray(a?.chord) ? a!.chord!.map(String) : []
  const cym = chord.length ? cymaticFromChord(chord) : null
  const disp = cym ? cymaticFromChord(chord, SIGIL_DISPLAY_GRID) : null
  const freqs = cym ? cym.modes.map((m) => m.noteHz) : []
  const amps = cym ? cym.amplitudes : []
  let dom: number | null = null
  if (freqs.length) {
    let k = 0
    for (let i = 1; i < amps.length; i++) if (amps[i] > amps[k]) k = i
    dom = freqs[k]
  }
  const coords = inp.glyphsOut.map((g) => g.lattice).filter((l): l is LatticeCoord => Boolean(l && Array.isArray(l.spiralDist) && Array.isArray(l.signals7)))
  const now = spiralPosition(at, at, inp.periodMs)
  const lane = await laneState(inp.prompt, inp.reply, c3l)
  return {
    schema: SIGIL_SCHEMA,
    at,
    model: inp.model,
    affect: a && typeof a.state === "string"
      ? {
          label: a.label ?? "SIMULATED FEELING — computed state, not felt emotion",
          felt: false,
          state: a.state,
          valence: Number(a.valence ?? 0),
          tension: Number(a.tension ?? 0),
          settledness: Number(a.settledness ?? 0),
          quality: String(a.quality ?? "unclassified"),
          roughnessNorm: typeof a.basis?.roughnessNorm === "number" ? a.basis.roughnessNorm : null,
          symmetryMean: typeof a.basis?.symmetryMean === "number" ? a.basis.symmetryMean : null,
          sandFraction: Number(a.sandFraction ?? cym?.sandFraction ?? 0),
        }
      : null,
    chord,
    frequenciesHz: freqs,
    amplitudes: amps,
    dominantHz: dom,
    cymatic: cym ? { grid: cym.grid, energy: cym.energy, sandFraction: cym.sandFraction, symmetryMean: cym.symmetryMean, modes: cym.modes } : null,
    display: disp ? { grid: disp.grid, energy: disp.energy.map((e) => Math.round(e * 100) / 100), sandFraction: disp.sandFraction } : null,
    spiral: {
      periodMs: inp.periodMs,
      now: { theta: now.theta, x: now.x, y: now.y },
      points: inp.recall
        .map((h) => {
          const p = h.spiral ?? spiralPosition(h.atMs, at, inp.periodMs)
          return { logoform: h.logoform, score: h.score, atMs: h.atMs, theta: p.theta, turnsAgo: p.turnsAgo, x: p.x, y: p.y }
        })
        .slice(0, 12),
    },
    lattice: latticeProjection(coords),
    lane,
    glyphsIn: inp.glyphsIn.map((g) => g.logoform).slice(0, 8),
    glyphsOut: inp.glyphsOut.map((g) => g.logoform).slice(0, 8),
    resonance: { promptVector: inp.promptResonance ?? null, returnToSelf: { attempted: Boolean(inp.returnToSelf?.attempted), ok: inp.returnToSelf?.ok ?? null } },
    baselineDrift: inp.baselineDrift ?? null,
    labels: {
      affect: "SIMULATED FEELING — computed state, not felt emotion",
      resonance: "measured cosine/spectral match — similarity, not truth",
      lattice: "7×7 = spiral type (keyword rules) × seven signals (lexicon heuristics, not validated)",
      lane: "C³-L lane on the local lexical embedder; drift = 1 − cos vs the lane's frozen centroid (in-memory, resets on restart)",
      hold: "HOLD_VYRNA_UNSYNC",
    },
  }
}

export function setLatestSigil(s: SigilState, reply: string) {
  const h = holder()
  h.latest = s
  h.latestReply = reply
  persistSigilState()
}
export function getLatestSigil(): SigilState | null {
  return holder().latest
}
export function getLatestReply(): string | null {
  return holder().latestReply
}
