/**
 * MultiDimPool — TS port of ty.brain.MultiDimPool plus a learned-answer tier.
 *
 * Glyph tier (Kotlin-faithful): buckets keyed by (lane, hzBucket=floor(hz*2), MODE, TASKCLASS),
 *   each bucket a newest-first deque capped at fib(8)=21 (clamped 5..55).
 * Learned tier (new, both engines): question→answer entries written back after a successful
 *   model fallback (or stored by the operator). Capped at BRAIN_MAX_LEARNED (default 2000);
 *   eviction drops the lowest (verified, confidence, hits, recency) entry.
 */
import { randomUUID } from "node:crypto"
import { fibShardSize } from "./pulseMath"
import type { SymbolGlyph } from "./types"
import { cosine, LOCAL_EMBEDDER_ID, localEmbed } from "./embedder"

export type PoolKey = { lane: string; hzBucket: number; mode: string; taskClass: string }

export function poolKeyOf(lane: string, hz: number, mode: string, taskClass: string): PoolKey {
  // Kotlin: (hz * 2.0).toInt() → truncation toward zero
  return { lane: lane.toLowerCase(), hzBucket: Math.trunc(hz * 2), mode: mode.toUpperCase(), taskClass: taskClass.toUpperCase() }
}

export function keyString(k: PoolKey): string {
  return `${k.lane}|${k.hzBucket}|${k.mode}|${k.taskClass}`
}

/** Normalise question text for exact-query matching (same rule in Kotlin normalizeQuery). */
export function normalizeQuery(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ")
}

export function makeSymbol(p: Partial<SymbolGlyph> & { glyph: string }): SymbolGlyph {
  return {
    id: p.id || randomUUID(),
    glyph: p.glyph,
    lesson: p.lesson ?? "",
    lane: p.lane ?? "build",
    hz: typeof p.hz === "number" ? p.hz : 7.83,
    mode: p.mode ?? "BUILD",
    tags: Array.isArray(p.tags) ? p.tags : [],
    resonance: typeof p.resonance === "number" ? p.resonance : 1.0,
    createdAtMs: p.createdAtMs ?? Date.now(),
    ...(p.query !== undefined ? { query: p.query } : {}),
    ...(p.answer !== undefined ? { answer: p.answer } : {}),
    source: p.source ?? "symbolic",
    provider: p.provider ?? null,
    model: p.model ?? null,
    confidence: typeof p.confidence === "number" ? p.confidence : 1.0,
    verified: p.verified ?? p.source !== "model",
    hits: p.hits ?? 0,
    lastHitAtMs: p.lastHitAtMs ?? null,
    ...(p.vectors ? { vectors: p.vectors } : {}),
    ...(p.taskClass ? { taskClass: p.taskClass } : {}),
    tier: p.tier ?? "glyph",
  }
}

export type SemanticHit = { symbol: SymbolGlyph; similarity: number }

export class MultiDimPool {
  private buckets = new Map<string, SymbolGlyph[]>()
  private learned = new Map<string, SymbolGlyph>()
  readonly depth: number
  readonly maxLearned: number

  constructor(opts: { maxFibDepthIndex?: number; maxLearned?: number } = {}) {
    this.depth = fibShardSize(opts.maxFibDepthIndex ?? 8, 5, 55)
    this.maxLearned = opts.maxLearned ?? (Number(process.env.BRAIN_MAX_LEARNED) || 2000)
  }

  // ---------------- glyph tier (Kotlin-faithful) ----------------
  private pushBucket(key: PoolKey, symbol: SymbolGlyph) {
    const ks = keyString(key)
    const q = this.buckets.get(ks) ?? []
    q.unshift(symbol)
    while (q.length > this.depth) q.pop()
    this.buckets.set(ks, q)
  }

  put(symbol: SymbolGlyph): SymbolGlyph {
    const s = { ...symbol, tier: "glyph" as const, taskClass: symbol.mode.toUpperCase() }
    this.pushBucket(poolKeyOf(s.lane, s.hz, s.mode, s.mode), s)
    return s
  }

  putForTask(symbol: SymbolGlyph, taskClass: string): SymbolGlyph {
    const s = { ...symbol, tier: "glyph" as const, taskClass: taskClass.toUpperCase() }
    this.pushBucket(poolKeyOf(s.lane, s.hz, s.mode, taskClass), s)
    return s
  }

  get(key: PoolKey): SymbolGlyph | null {
    return this.buckets.get(keyString(key))?.[0] ?? null
  }

  /** Kotlin lookup(): exact key, then same lane+mode any hz bucket. Returns match kind too. */
  lookupWithKind(
    lane: string,
    hz: number,
    mode: string,
    taskClass: string,
    glyph?: string | null,
  ): { symbol: SymbolGlyph; kind: "exact_key" | "lane_mode" } | null {
    const hit = this.get(poolKeyOf(lane, hz, mode, taskClass))
    if (hit && (glyph == null || hit.glyph === glyph || hit.tags.includes(glyph))) return { symbol: hit, kind: "exact_key" }
    const l = lane.toLowerCase()
    const m = mode.toUpperCase()
    for (const [ks, q] of this.buckets) {
      const [kl, , km] = ks.split("|")
      if (kl === l && km === m) {
        const found = q.find((g) => glyph == null || g.glyph === glyph || g.tags.includes(glyph))
        if (found) return { symbol: found, kind: "lane_mode" }
      }
    }
    return null
  }

  lookup(lane: string, hz: number, mode: string, taskClass: string, glyph?: string | null): SymbolGlyph | null {
    return this.lookupWithKind(lane, hz, mode, taskClass, glyph)?.symbol ?? null
  }

  recallByGlyph(glyph: string, limit = 12): SymbolGlyph[] {
    const out: SymbolGlyph[] = []
    for (const q of this.buckets.values()) {
      for (const s of q) {
        if (s.glyph === glyph || s.tags.includes(glyph)) {
          out.push(s)
          if (out.length >= limit) return out
        }
      }
    }
    return out
  }

  // ---------------- learned tier ----------------
  putLearned(symbol: SymbolGlyph): SymbolGlyph {
    const s: SymbolGlyph = { ...symbol, tier: "learned", query: symbol.query ? normalizeQuery(symbol.query) : symbol.query }
    // replace an existing entry for the same normalised query (latest wins, keep hit count)
    for (const [id, e] of this.learned) {
      if (e.query && s.query && e.query === s.query) {
        s.hits = Math.max(s.hits ?? 0, e.hits ?? 0)
        this.learned.delete(id)
      }
    }
    this.learned.set(s.id, s)
    this.evictLearned()
    return s
  }

  private evictLearned() {
    while (this.learned.size > this.maxLearned) {
      let worst: SymbolGlyph | null = null
      const score = (e: SymbolGlyph) =>
        (e.verified ? 1000 : 0) + (e.confidence ?? 0) * 100 + (e.hits ?? 0) + (e.lastHitAtMs ?? e.createdAtMs) / 1e13
      for (const e of this.learned.values()) if (!worst || score(e) < score(worst)) worst = e
      if (!worst) break
      this.learned.delete(worst.id)
    }
  }

  findById(id: string): SymbolGlyph | null {
    const l = this.learned.get(id)
    if (l) return l
    for (const q of this.buckets.values()) {
      const f = q.find((s) => s.id === id)
      if (f) return f
    }
    return null
  }

  /** Mutate an entry in place (hits, verification). */
  update(id: string, patch: Partial<SymbolGlyph>): SymbolGlyph | null {
    const l = this.learned.get(id)
    if (l) {
      const n = { ...l, ...patch }
      this.learned.set(id, n)
      return n
    }
    for (const q of this.buckets.values()) {
      const i = q.findIndex((s) => s.id === id)
      if (i >= 0) {
        q[i] = { ...q[i], ...patch }
        return q[i]
      }
    }
    return null
  }

  remove(id: string): boolean {
    if (this.learned.delete(id)) return true
    for (const [ks, q] of this.buckets) {
      const i = q.findIndex((s) => s.id === id)
      if (i >= 0) {
        q.splice(i, 1)
        if (q.length === 0) this.buckets.delete(ks)
        return true
      }
    }
    return false
  }

  /** Exact normalised-question match over entries that carry an answer. */
  exactQuery(query: string, lane?: string | null): SymbolGlyph | null {
    const nq = normalizeQuery(query)
    if (!nq) return null
    for (const s of this.answerable()) {
      if (lane && s.lane !== lane) continue
      if (s.query === nq) return s
    }
    return null
  }

  /** All entries that can answer a question (have query + answer). */
  answerable(): SymbolGlyph[] {
    const out: SymbolGlyph[] = []
    for (const s of this.learned.values()) if (s.query && s.answer) out.push(s)
    for (const q of this.buckets.values()) for (const s of q) if (s.query && s.answer) out.push(s)
    return out
  }

  /**
   * Meaning-based lookup: best cosine between the query vector and each entry's vector for the SAME
   * embedder id (vectors from different embedders are never compared). Local vectors are recomputed.
   */
  semanticLookup(queryVec: number[], embedderId: string, threshold: number, lane?: string | null): SemanticHit | null {
    let best: SemanticHit | null = null
    for (const s of this.answerable()) {
      if (lane && s.lane !== lane) continue
      const v = embedderId === LOCAL_EMBEDDER_ID ? localEmbed(s.query!) : s.vectors?.[embedderId]
      if (!v) continue
      const sim = cosine(queryVec, v)
      if (!best || sim > best.similarity) best = { symbol: s, similarity: sim }
    }
    return best && best.similarity >= threshold ? best : null
  }

  /** Entries missing a vector for a model embedder (so the runtime can backfill them). */
  missingVectors(embedderId: string): SymbolGlyph[] {
    if (embedderId === LOCAL_EMBEDDER_ID) return []
    return this.answerable().filter((s) => !s.vectors?.[embedderId])
  }

  size(): number {
    let n = this.learned.size
    for (const q of this.buckets.values()) n += q.length
    return n
  }

  learnedSize(): number {
    return this.learned.size
  }

  depthLimit(): number {
    return this.depth
  }

  keys(): PoolKey[] {
    return [...this.buckets.keys()].map((ks) => {
      const [lane, hb, mode, taskClass] = ks.split("|")
      return { lane, hzBucket: Number(hb), mode, taskClass }
    })
  }

  /** Flat export for persistence / UI (glyph tier newest-first per bucket, then learned). */
  all(): SymbolGlyph[] {
    const out: SymbolGlyph[] = []
    for (const q of this.buckets.values()) out.push(...q)
    out.push(...this.learned.values())
    return out
  }

  /** Re-hydrate from persisted entries (bucket order preserved: entries are newest-first). */
  load(entries: SymbolGlyph[]) {
    this.buckets.clear()
    this.learned.clear()
    const glyphs = entries.filter((e) => e.tier !== "learned")
    // persisted newest-first per bucket → push oldest first so unshift restores order
    for (const s of [...glyphs].reverse()) {
      this.pushBucket(poolKeyOf(s.lane, s.hz, s.mode, s.taskClass || s.mode), { ...s, tier: "glyph" })
    }
    for (const s of entries.filter((e) => e.tier === "learned")) this.learned.set(s.id, s)
    this.evictLearned()
  }
}
