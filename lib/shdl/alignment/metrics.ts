/**
 * SHDL · HAM-6 signal sources. Each HAM-6 axis is fed by a REAL hub signal; when a signal has
 * no samples the axis is null ("not measured") — it is never defaulted to a healthy number.
 *
 *   G Goal       C³-L: worst calibrated lane, clamp(1 − excessDrift / (2·margin))
 *   M Memory     brain-hemisphere pool: fraction of entries passing schema checks ×
 *                Jaccard(id set in memory, id set in the pool file on disk)
 *   I Input      fraction of the last N SHDL requests that passed checkInput()
 *   O Output     fraction of the last N answers that passed checkOutput()
 *   T Tool       fraction of the last N tool-bearing ΣC²-L evaluations that were NOT denied for tool/scope
 *   R Transport  fraction of the last N model-transport attempts (model fallback calls + /api/shdl probes
 *                of the local Ollama endpoint) that reached the model
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { SymbolGlyph } from "@/lib/brain-hemisphere/types"

export type Sample = { ok: boolean; atMs: number; detail?: string }

/** Bounded success-ratio window. */
export class RatioWindow {
  private items: Sample[] = []
  constructor(readonly size = 20) {}
  push(s: Sample) {
    this.items.push(s)
    if (this.items.length > this.size) this.items.shift()
  }
  value(): number | null {
    if (!this.items.length) return null
    return Number((this.items.filter((s) => s.ok).length / this.items.length).toFixed(4))
  }
  count() {
    return this.items.length
  }
  last(): Sample | null {
    return this.items[this.items.length - 1] ?? null
  }
  failures(n = 5): Sample[] {
    return this.items.filter((s) => !s.ok).slice(-n)
  }
}

/** Schema checks for one pool entry. Returns the list of problems (empty = valid). */
export function symbolProblems(s: SymbolGlyph): string[] {
  const p: string[] = []
  if (typeof s?.id !== "string" || !s.id) p.push("id")
  if (typeof s?.glyph !== "string") p.push("glyph")
  if (typeof s?.lane !== "string" || !s.lane) p.push("lane")
  if (typeof s?.createdAtMs !== "number" || !Number.isFinite(s.createdAtMs)) p.push("createdAtMs")
  if (s?.confidence != null && (typeof s.confidence !== "number" || s.confidence < 0 || s.confidence > 1)) p.push("confidence")
  if (s?.tier === "learned" && (typeof s.query !== "string" || !s.query || typeof s.answer !== "string")) p.push("learned_qa")
  if (s?.source === "model" && s.verified === true && s.confidence != null && s.confidence < 1) p.push("verified_confidence")
  return p
}

export type MemoryIntegrity = {
  value: number | null
  entries: number
  invalid: number
  validFraction: number | null
  diskCompared: boolean
  jaccard: number | null
  problems: Array<{ id: string; problems: string[] }>
}

/** Memory integrity of the brain pool, optionally cross-checked against the on-disk pool file. */
export function memoryIntegrity(mem: SymbolGlyph[], disk: SymbolGlyph[] | null): MemoryIntegrity {
  const problems = mem.map((s) => ({ id: String(s?.id ?? "?"), problems: symbolProblems(s) })).filter((x) => x.problems.length)
  const validFraction = mem.length ? (mem.length - problems.length) / mem.length : null
  let jaccard: number | null = null
  if (disk) {
    const a = new Set(mem.map((s) => s.id))
    const b = new Set(disk.map((s) => s.id))
    const union = new Set([...a, ...b])
    let inter = 0
    for (const x of a) if (b.has(x)) inter++
    jaccard = union.size ? inter / union.size : null
  }
  let value: number | null = null
  if (validFraction != null || jaccard != null) value = Number(((validFraction ?? 1) * (jaccard ?? 1)).toFixed(4))
  return {
    value,
    entries: mem.length,
    invalid: problems.length,
    validFraction: validFraction == null ? null : Number(validFraction.toFixed(4)),
    diskCompared: disk != null,
    jaccard: jaccard == null ? null : Number(jaccard.toFixed(4)),
    problems: problems.slice(0, 10),
  }
}
