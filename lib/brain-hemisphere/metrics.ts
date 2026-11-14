/**
 * Brain metrics — counted from real requests only (no synthetic numbers).
 * latencySavedMs is an ESTIMATE: hits × (avg fallback latency − avg hit latency); null until both are measured.
 */
export type BrainMetricsSnapshot = {
  asks: number
  symbolicHits: number
  exactHits: number
  semanticHits: number
  fallbacks: number
  modelAnswers: number
  modelUnavailable: number
  modelErrors: number
  writeBacks: number
  confirmed: number
  forgotten: number
  hitRate: number | null
  avgHitLatencyMs: number | null
  avgFallbackLatencyMs: number | null
  latencySavedMsEstimate: number | null
  since: string
}

export class BrainMetrics {
  asks = 0
  exactHits = 0
  semanticHits = 0
  fallbacks = 0
  modelAnswers = 0
  modelUnavailable = 0
  modelErrors = 0
  writeBacks = 0
  confirmed = 0
  forgotten = 0
  hitLatencyTotal = 0
  hitLatencyCount = 0
  fallbackLatencyTotal = 0
  fallbackLatencyCount = 0
  sinceMs = Date.now()

  recordHit(kind: "exact_query" | "semantic", latencyMs: number) {
    this.asks++
    if (kind === "exact_query") this.exactHits++
    else this.semanticHits++
    this.hitLatencyTotal += latencyMs
    this.hitLatencyCount++
  }

  recordFallback(state: "model_answer" | "model_unavailable" | "model_error", latencyMs: number) {
    this.asks++
    this.fallbacks++
    if (state === "model_answer") {
      this.modelAnswers++
      // only successful model calls define the "cost" of a miss
      this.fallbackLatencyTotal += latencyMs
      this.fallbackLatencyCount++
    } else if (state === "model_unavailable") this.modelUnavailable++
    else this.modelErrors++
  }

  snapshot(): BrainMetricsSnapshot {
    const hits = this.exactHits + this.semanticHits
    const avgHit = this.hitLatencyCount ? this.hitLatencyTotal / this.hitLatencyCount : null
    const avgFb = this.fallbackLatencyCount ? this.fallbackLatencyTotal / this.fallbackLatencyCount : null
    return {
      asks: this.asks,
      symbolicHits: hits,
      exactHits: this.exactHits,
      semanticHits: this.semanticHits,
      fallbacks: this.fallbacks,
      modelAnswers: this.modelAnswers,
      modelUnavailable: this.modelUnavailable,
      modelErrors: this.modelErrors,
      writeBacks: this.writeBacks,
      confirmed: this.confirmed,
      forgotten: this.forgotten,
      hitRate: this.asks ? hits / this.asks : null,
      avgHitLatencyMs: avgHit,
      avgFallbackLatencyMs: avgFb,
      latencySavedMsEstimate: avgHit != null && avgFb != null ? Math.max(0, hits * (avgFb - avgHit)) : null,
      since: new Date(this.sinceMs).toISOString(),
    }
  }

  toJSON() {
    const { ...o } = this
    return o
  }

  static from(o: Partial<BrainMetrics> | null | undefined): BrainMetrics {
    const m = new BrainMetrics()
    if (o && typeof o === "object") {
      for (const k of Object.keys(m) as Array<keyof BrainMetrics>) {
        const v = (o as Record<string, unknown>)[k as string]
        if (typeof v === "number" && Number.isFinite(v)) (m as unknown as Record<string, number>)[k as string] = v
      }
    }
    return m
  }
}
