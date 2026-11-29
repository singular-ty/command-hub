/**
 * Fourier spiral memory (phase 1): a real retrieval index over glyph nodes.
 *
 * Time spiral: every entry sits at angle θ = 2π·((atMs mod P)/P) on a spiral whose turn count is its age in periods
 * (P = HARMONIC_SPIRAL_PERIOD_MS, default 24 h). Spectral features: each entry keeps its harmonic signature
 * (chroma + DFT magnitudes of its vector, signature.ts).
 * Recall score (every term returned, weights configurable):
 *   wRes·resonance(query, entry)  +  wPhase·(1+cos Δθ)/2  +  wRec·exp(−age / halfLife)
 * Only entries from the same embedder are scored. Persistence: HARMONIC_DATA_DIR/spiral.json (default
 * local-data/harmonic, git-ignored), written atomically with mode 600.
 * USER-ORIGINATED (Fourier spiral memory): Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import type { GlyphKind, GlyphNode, GlyphRole } from "./compiler"
import { resonance, type HarmonicSignature, type Resonance } from "./signature"
import type { LatticeCoord } from "./lattice"

export const SPIRAL_SCHEMA = "harmonic.spiral-memory/v1" as const

export type MemoryEntry = {
  id: string
  atMs: number
  role: GlyphRole
  kind: GlyphKind
  text: string
  logoform: string
  terms: string[]
  embedderId: string
  vector: number[]
  signature: HarmonicSignature
  provider: string | null
  model: string | null
  callId: string | null
  lane: string | null
  lattice?: LatticeCoord
}

export type RecallWeights = { resonance: number; phase: number; recency: number }
export const DEFAULT_RECALL_WEIGHTS: RecallWeights = { resonance: 0.75, phase: 0.1, recency: 0.15 }

export type RecallHit = {
  id: string
  text: string
  logoform: string
  role: GlyphRole
  provider: string | null
  atMs: number
  score: number
  resonance: Resonance
  phase: number
  recency: number
  spiral: { theta: number; turnsAgo: number; x: number; y: number }
  lattice: LatticeCoord | null
  signals7: number[] | null
}

const r4 = (x: number) => Math.round(x * 10000) / 10000
const envNum = (k: string, d: number) => {
  const n = Number(process.env[k])
  return Number.isFinite(n) && n > 0 ? n : d
}

export function harmonicDataDir(): string {
  return process.env.HARMONIC_DATA_DIR?.trim() || path.join(process.cwd(), "local-data", "harmonic")
}

export function spiralPosition(atMs: number, nowMs: number, periodMs: number) {
  const theta = (2 * Math.PI * (((atMs % periodMs) + periodMs) % periodMs)) / periodMs
  const turnsAgo = Math.max(0, (nowMs - atMs) / periodMs)
  const r = 1 + turnsAgo
  return { theta: r4(theta), turnsAgo: r4(turnsAgo), x: r4(r * Math.cos(theta)), y: r4(r * Math.sin(theta)) }
}

export class SpiralMemory {
  private entries: MemoryEntry[] = []
  readonly periodMs: number
  readonly halfLifeMs: number
  readonly maxEntries: number
  constructor(
    readonly file: string | null = path.join(harmonicDataDir(), "spiral.json"),
    opts: { periodMs?: number; halfLifeMs?: number; maxEntries?: number } = {},
  ) {
    this.periodMs = opts.periodMs ?? envNum("HARMONIC_SPIRAL_PERIOD_MS", 24 * 3600_000)
    this.halfLifeMs = opts.halfLifeMs ?? envNum("HARMONIC_RECENCY_HALFLIFE_MS", 7 * 24 * 3600_000)
    this.maxEntries = opts.maxEntries ?? envNum("HARMONIC_MAX_MEMORY", 5000)
    this.load()
  }

  private load() {
    if (!this.file) return
    try {
      const j = JSON.parse(fs.readFileSync(this.file, "utf8"))
      if (j?.schema === SPIRAL_SCHEMA && Array.isArray(j.entries)) this.entries = j.entries
    } catch {
      /* no file yet */
    }
  }

  private save() {
    if (!this.file) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ schema: SPIRAL_SCHEMA, entries: this.entries }), { mode: 0o600 })
    fs.renameSync(tmp, this.file)
  }

  size(embedderId?: string) {
    return embedderId ? this.entries.filter((e) => e.embedderId === embedderId).length : this.entries.length
  }

  embedders(): Record<string, number> {
    const m: Record<string, number> = {}
    for (const e of this.entries) m[e.embedderId] = (m[e.embedderId] ?? 0) + 1
    return m
  }

  add(nodes: GlyphNode[], meta: { provider?: string | null; model?: string | null; callId?: string | null; lane?: string | null; atMs?: number } = {}): number {
    const at = meta.atMs ?? Date.now()
    let added = 0
    for (const n of nodes) {
      if (this.entries.some((e) => e.id === n.id && e.embedderId === n.signature.embedderId)) continue
      this.entries.push({
        id: n.id,
        atMs: at,
        role: n.role,
        kind: n.kind,
        text: n.text,
        logoform: n.logoform,
        terms: n.terms,
        embedderId: n.signature.embedderId,
        vector: n.vector,
        signature: n.signature,
        provider: meta.provider ?? null,
        model: meta.model ?? null,
        callId: meta.callId ?? null,
        lane: meta.lane ?? null,
        lattice: n.lattice,
      })
      added++
    }
    if (this.entries.length > this.maxEntries) this.entries.splice(0, this.entries.length - this.maxEntries)
    if (added) this.save()
    return added
  }

  recall(
    query: { vector: number[]; signature: HarmonicSignature },
    opts: { k?: number; nowMs?: number; weights?: RecallWeights; minScore?: number; excludeCallId?: string | null; roles?: GlyphRole[] } = {},
  ): RecallHit[] {
    const now = opts.nowMs ?? Date.now()
    const w = opts.weights ?? DEFAULT_RECALL_WEIGHTS
    const tot = w.resonance + w.phase + w.recency || 1
    const qTheta = spiralPosition(now, now, this.periodMs).theta
    const hits: RecallHit[] = []
    for (const e of this.entries) {
      if (e.embedderId !== query.signature.embedderId) continue
      if (opts.excludeCallId && e.callId === opts.excludeCallId) continue
      if (opts.roles && !opts.roles.includes(e.role)) continue
      const res = resonance(query, e)
      const sp = spiralPosition(e.atMs, now, this.periodMs)
      const phase = (1 + Math.cos(sp.theta - qTheta)) / 2
      const recency = Math.exp((-Math.LN2 * Math.max(0, now - e.atMs)) / this.halfLifeMs)
      const score = (w.resonance * res.score + w.phase * phase + w.recency * recency) / tot
      hits.push({ id: e.id, text: e.text, logoform: e.logoform, role: e.role, provider: e.provider, atMs: e.atMs, score: r4(score), resonance: res, phase: r4(phase), recency: r4(recency), spiral: sp, lattice: e.lattice ?? null, signals7: e.lattice?.signals7 ?? null })
    }
    return hits
      .filter((h) => h.score >= (opts.minScore ?? 0))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(1, Math.min(opts.k ?? 5, 50)))
  }

  /** Newest `limit` entries (optionally one embedder), oldest first. */
  list(opts: { embedderId?: string; limit?: number } = {}): MemoryEntry[] {
    const xs = opts.embedderId ? this.entries.filter((e) => e.embedderId === opts.embedderId) : this.entries
    return xs.slice(-Math.max(1, Math.min(opts.limit ?? 400, 5000)))
  }

  clear() {
    this.entries = []
    this.save()
  }
}
