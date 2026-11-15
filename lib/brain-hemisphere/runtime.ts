/**
 * BrainRuntime (TS port) — symbolic-first, model-fallback, learning runtime.
 *
 * ask flow:
 *   1. exact normalised-question match in the pool        → SYMBOLIC_FAST (match=exact_query)
 *   2. meaning-based match (embedder cosine ≥ threshold)  → SYMBOLIC_FAST (match=semantic)
 *   3. miss → TOKEN_FALLBACK → real model call (lib/llm / local Ollama)
 *        ok          → answer returned + written back to the learned tier (source=model, unverified)
 *        unreachable → state=model_unavailable, answer=null (never fabricated)
 * Pool + metrics persist to BRAIN_POOL_FILE / BRAIN_DATA_DIR/pool.json after every mutation.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · "pulse/Hz" are scheduling metaphors.
 */
import { BrainMetrics } from "./metrics"
import { localEmbedder, pickEmbedder, type Embedder } from "./embedder"
import { defaultModelClient, modelMode, type ModelClient } from "./fallback"
import { CorpusCallosum, LeftHemisphere, makeTask, PrefrontalScheduler, RightHemisphere } from "./hemispheres"
import { makeSymbol, MultiDimPool, normalizeQuery } from "./pool"
import { BrownNoise, PinkNoise, phaseSnapshot, samplePair } from "./pulseMath"
import { defaultPoolPath, readPoolFile, writePoolFile } from "./store"
import { HOLD, type BrainRequest, type BrainResponse, type PulseSnapshot, type SymbolGlyph } from "./types"


export type BrainRuntimeOptions = {
  poolPath?: string | null // null → in-memory only
  modelClient?: ModelClient
  embedder?: Embedder | "auto"
  dtMs?: number
  now?: () => number
}

export type DecisionLogEntry = {
  atMs: number
  query: string
  badge: "SYMBOLIC_FAST" | "TOKEN_FALLBACK"
  state: string
  match: string
  similarity: number | null
  latencyMs: number
  provider: string | null
  model: string | null
  learned: boolean
  symbolId: string | null
  embedder: string | null
}

const base = (action: string): BrainResponse => ({ ok: true, action, hold: HOLD, lattice_sync: false, engine: "ts-port" })

export class BrainRuntime {
  readonly pool = new MultiDimPool()
  readonly bus = new CorpusCallosum()
  readonly left = new LeftHemisphere(this.bus, this.pool)
  readonly right = new RightHemisphere(this.bus, this.pool)
  readonly scheduler = new PrefrontalScheduler(this.bus, this.pool, this.left, this.right)
  metrics = new BrainMetrics()
  readonly decisions: DecisionLogEntry[] = []
  private pink = new PinkNoise()
  private brown = new BrownNoise()
  private startedAt: number
  readonly dtMs: number
  readonly poolPath: string | null
  private modelClient: ModelClient
  private embedderOpt: Embedder | "auto"
  private lastEmbedderReason = "not_yet_selected"
  private lastEmbedderId: string | null = null
  private now: () => number

  constructor(opts: BrainRuntimeOptions = {}) {
    this.now = opts.now ?? Date.now
    this.startedAt = this.now()
    this.dtMs = opts.dtMs ?? 16
    this.poolPath = opts.poolPath === undefined ? defaultPoolPath() : opts.poolPath
    this.modelClient = opts.modelClient ?? defaultModelClient
    this.embedderOpt = opts.embedder ?? "auto"
    this.load()
  }

  // ---------------------------------------------------------------- persistence
  load(): number {
    if (!this.poolPath) return 0
    const f = readPoolFile(this.poolPath)
    if (!f) return 0
    this.pool.load(f.symbols)
    this.right.reindex(this.pool.all().filter((s) => s.tier !== "learned"))
    this.metrics = BrainMetrics.from(f.metrics as never)
    return f.symbols.length
  }

  persist(): void {
    if (!this.poolPath) return
    writePoolFile(this.poolPath, {
      engine: "ts-port",
      symbols: this.pool.all(),
      metrics: this.metrics.toJSON() as unknown as Record<string, number>,
    })
  }

  // ---------------------------------------------------------------- pulse (metaphor)
  currentTick(): number {
    return Math.max(1, Math.floor((this.now() - this.startedAt) / this.dtMs))
  }

  currentPulse(): PulseSnapshot {
    const hz = this.right.getLane("build")?.hz ?? 10
    return phaseSnapshot(this.currentTick(), hz, this.dtMs)
  }

  // ---------------------------------------------------------------- embedder
  private async embedder(): Promise<Embedder> {
    if (this.embedderOpt !== "auto") {
      this.lastEmbedderReason = "configured"
      this.lastEmbedderId = this.embedderOpt.id
      return this.embedderOpt
    }
    const { embedder, reason } = await pickEmbedder()
    this.lastEmbedderReason = reason
    this.lastEmbedderId = embedder.id
    return embedder
  }

  /** Embed with the chosen embedder; on a model-embedder error degrade to local (labelled). */
  private async embedQuery(text: string): Promise<{ embedder: Embedder; vec: number[] }> {
    const e = await this.embedder()
    try {
      const [vec] = await e.embed([text])
      // backfill vectors for older entries that lack this model embedder's vector
      if (e.kind === "model") {
        const missing = this.pool.missingVectors(e.id).slice(0, 64)
        if (missing.length) {
          const vs = await e.embed(missing.map((m) => m.query!))
          missing.forEach((m, i) => this.pool.update(m.id, { vectors: { ...(m.vectors || {}), [e.id]: vs[i] } }))
        }
      }
      return { embedder: e, vec }
    } catch (err) {
      this.lastEmbedderReason = `${e.id}_failed(${err instanceof Error ? err.message : String(err)})→local`
      this.lastEmbedderId = localEmbedder.id
      const [vec] = await localEmbedder.embed([text])
      return { embedder: localEmbedder, vec }
    }
  }

  private log(entry: DecisionLogEntry) {
    this.decisions.unshift(entry)
    if (this.decisions.length > 100) this.decisions.pop()
  }

  // ---------------------------------------------------------------- ask (the learning loop)
  async ask(req: BrainRequest): Promise<BrainResponse> {
    const t0 = performance.now()
    const query = (req.query || "").trim()
    if (!query) return { ...base("ask"), ok: false, error: "query_required" }
    const lane = req.lane || "build"
    const taskClass = (req.taskClass || this.right.getLane(lane)?.mode || "BUILD").toUpperCase()
    const laneFilter = req.lane || null

    // 1 + 2: symbolic pool (exact, then meaning-based)
    if (!req.forceModel) {
      const exact = this.pool.exactQuery(query, laneFilter)
      let hit: { symbol: SymbolGlyph; similarity: number; match: "exact_query" | "semantic"; embedder: string | null } | null = exact
        ? { symbol: exact, similarity: 1, match: "exact_query", embedder: null }
        : null
      let embedderId: string | null = null
      let queryVec: number[] | null = null
      if (!hit) {
        const { embedder, vec } = await this.embedQuery(query)
        embedderId = embedder.id
        queryVec = vec
        const sem = this.pool.semanticLookup(vec, embedder.id, embedder.threshold, laneFilter)
        if (sem) hit = { ...sem, match: "semantic", embedder: embedder.id }
      }
      if (hit) {
        const latencyMs = performance.now() - t0
        const sym = this.pool.update(hit.symbol.id, { hits: (hit.symbol.hits ?? 0) + 1, lastHitAtMs: this.now() }) ?? hit.symbol
        this.metrics.recordHit(hit.match, latencyMs)
        const confidence = Number(((sym.confidence ?? 1) * hit.similarity).toFixed(4))
        this.bus.emit({
          type: "ScheduleDecision",
          lead: "RIGHT",
          lane,
          badge: "SYMBOLIC_FAST",
          reason: `pool_hit:${hit.match}`,
          match: hit.match,
          similarity: hit.similarity,
        })
        this.log({
          atMs: this.now(),
          query,
          badge: "SYMBOLIC_FAST",
          state: "symbolic_hit",
          match: hit.match,
          similarity: hit.similarity,
          latencyMs,
          provider: sym.provider ?? null,
          model: sym.model ?? null,
          learned: false,
          symbolId: sym.id,
          embedder: hit.embedder,
        })
        this.persist()
        return {
          ...base("ask"),
          badge: "SYMBOLIC_FAST",
          lead: "RIGHT",
          lane,
          state: "symbolic_hit",
          answer: sym.answer ?? null,
          result: `pool_hit:${hit.match}`,
          symbol: sym,
          poolHit: true,
          match: hit.match,
          similarity: hit.similarity,
          confidence,
          embedder: hit.embedder,
          provider: sym.provider ?? null,
          model: sym.model ?? null,
          latencyMs,
          learned: false,
          pulse: this.currentPulse(),
        }
      }
      // keep the vector for write-back
      return this.fallback(req, query, lane, taskClass, t0, embedderId, queryVec)
    }
    return this.fallback(req, query, lane, taskClass, t0, null, null)
  }

  private async fallback(
    req: BrainRequest,
    query: string,
    lane: string,
    taskClass: string,
    t0: number,
    embedderId: string | null,
    queryVec: number[] | null,
  ): Promise<BrainResponse> {
    const lead = ["PATCH", "TRIAGE", "BUILD", "DEFENSE"].includes(taskClass) ? "LEFT" : "RIGHT"
    this.bus.emit({ type: "ScheduleDecision", lead, lane, badge: "TOKEN_FALLBACK", reason: `no_pool_hit;lead=${lead}`, match: "none" })
    const r = await this.modelClient(query, { lane, taskClass })
    this.bus.emit({ type: "ModelFallback", ok: r.ok, provider: r.provider, model: r.model, latencyMs: r.latencyMs, error: r.error })
    this.metrics.recordFallback(r.state, r.latencyMs)
    let learned = false
    let stored: SymbolGlyph | null = null
    if (r.ok && r.text && !req.noLearn) {
      const laneState = this.right.getLane(lane)
      stored = this.pool.putLearned(
        makeSymbol({
          glyph: req.glyph || "◈",
          lesson: r.text.slice(0, 160),
          lane,
          hz: laneState?.hz ?? 7.83,
          mode: taskClass,
          taskClass,
          tags: ["learned", "model"],
          query: normalizeQuery(query),
          answer: r.text,
          source: "model",
          provider: r.provider,
          model: r.model,
          confidence: Number(process.env.BRAIN_MODEL_CONFIDENCE) || 0.6,
          verified: false,
          vectors: embedderId && queryVec && embedderId !== localEmbedder.id ? { [embedderId]: queryVec } : undefined,
          tier: "learned",
        }),
      )
      learned = true
      this.metrics.writeBacks++
      this.bus.emit({ type: "WriteBack", symbolId: stored.id, source: "model", confidence: stored.confidence ?? 0.6 })
    }
    const latencyMs = performance.now() - t0
    this.log({
      atMs: this.now(),
      query,
      badge: "TOKEN_FALLBACK",
      state: r.state,
      match: "none",
      similarity: null,
      latencyMs,
      provider: r.provider,
      model: r.model,
      learned,
      symbolId: stored?.id ?? null,
      embedder: embedderId,
    })
    this.persist()
    return {
      ...base("ask"),
      ok: r.ok,
      badge: "TOKEN_FALLBACK",
      lead,
      lane,
      state: r.state,
      answer: r.ok ? r.text : null,
      result: r.ok ? "model_answer" : r.state,
      symbol: stored,
      poolHit: false,
      match: "none",
      similarity: null,
      confidence: stored?.confidence ?? null,
      embedder: embedderId,
      provider: r.provider,
      model: r.model,
      latencyMs,
      learned,
      error: r.ok ? null : (r.error ?? r.state),
      pulse: this.currentPulse(),
    }
  }

  // ---------------------------------------------------------------- action router (Kotlin parity + extensions)
  async handle(req: BrainRequest): Promise<BrainResponse> {
    const action = (req.action || "status").toLowerCase()
    switch (action) {
      case "status":
        return {
          ...base("status"),
          result: "brain_online",
          pulse: this.currentPulse(),
          noise: samplePair(this.pink, this.brown),
          lane: this.right.listLanes()[0]?.id ?? null,
        }
      case "post_task":
      case "task": {
        const task = makeTask(
          req.task ?? { title: req.query ?? "untitled", lane: req.lane ?? "build", taskClass: req.taskClass ?? "BUILD", kind: "OO_TASK" },
        )
        const d = this.scheduler.scheduleTask(task)
        return {
          ...base("post_task"),
          badge: d.badge,
          lead: d.lead,
          lane: d.lane,
          result: d.reason,
          task,
          symbol: d.symbol,
          poolHit: d.badge === "SYMBOLIC_FAST",
          match: d.match,
          pulse: this.currentPulse(),
        }
      }
      case "store_symbol":
      case "symbol": {
        const sym = makeSymbol({
          ...(req.symbol ?? {}),
          glyph: req.symbol?.glyph ?? req.glyph ?? req.query ?? "◈",
          lesson: req.symbol?.lesson ?? req.query ?? "stored",
          lane: req.symbol?.lane ?? req.lane ?? "creative",
          hz: req.symbol?.hz ?? req.hz ?? 8.0,
          mode: req.symbol?.mode ?? req.mode ?? "CREATIVE",
          source: req.symbol?.source ?? "operator",
        })
        const stored = this.right.storeForTask(sym, req.taskClass ?? sym.mode)
        this.persist()
        return { ...base("store_symbol"), badge: "SYMBOLIC_FAST", lead: "RIGHT", lane: stored.lane, symbol: stored, result: `stored:${stored.glyph}`, poolHit: true }
      }
      case "teach": {
        // operator-taught Q→A (verified, confidence 1.0) in the learned tier
        const q = (req.query || "").trim()
        const a = (req.symbol?.answer || "").trim()
        if (!q || !a) return { ...base("teach"), ok: false, error: "query_and_symbol.answer_required" }
        const lane = req.lane || "build"
        const stored = this.pool.putLearned(
          makeSymbol({ glyph: req.glyph || "✦", lesson: a.slice(0, 160), lane, hz: this.right.getLane(lane)?.hz ?? 7.83, mode: (req.taskClass || "BUILD").toUpperCase(), taskClass: (req.taskClass || "BUILD").toUpperCase(), tags: ["taught", "operator"], query: q, answer: a, source: "operator", confidence: 1, verified: true, tier: "learned" }),
        )
        this.metrics.writeBacks++
        this.bus.emit({ type: "WriteBack", symbolId: stored.id, source: "operator", confidence: 1 })
        this.persist()
        return { ...base("teach"), symbol: stored, result: "taught", learned: true }
      }
      case "confirm": {
        const s = req.id ? this.pool.update(req.id, { verified: true, confidence: 1 }) : null
        if (!s) return { ...base("confirm"), ok: false, error: "not_found" }
        this.metrics.confirmed++
        this.persist()
        return { ...base("confirm"), symbol: s, result: "verified" }
      }
      case "forget": {
        const ok = req.id ? this.pool.remove(req.id) : false
        if (ok) {
          this.metrics.forgotten++
          this.persist()
        }
        return { ...base("forget"), ok, result: ok ? "forgotten" : "not_found" }
      }
      case "recall": {
        const symbols = this.right.recall(req.glyph ?? null, req.lane ?? null)
        const hit = symbols.length > 0
        return { ...base("recall"), badge: hit ? "SYMBOLIC_FAST" : "TOKEN_FALLBACK", symbols, poolHit: hit, result: hit ? `recall:${symbols.length}` : "empty" }
      }
      case "schedule":
      case "decide": {
        const d = this.scheduler.decide({ lane: req.lane ?? "build", hz: req.hz ?? 7.83, mode: req.mode ?? "BUILD", taskClass: req.taskClass ?? "BUILD", glyph: req.glyph ?? null })
        return { ...base("schedule"), badge: d.badge, lead: d.lead, lane: d.lane, result: d.reason, symbol: d.symbol, poolHit: d.badge === "SYMBOLIC_FAST", match: d.match, pulse: this.currentPulse(), noise: samplePair(this.pink, this.brown) }
      }
      case "pulse": {
        const pulse = this.currentPulse()
        this.bus.emit({ type: "PulseTick", tick: pulse.tick, dtMs: this.dtMs, phase: pulse.phase })
        this.right.onPulse("build", pulse.phase)
        return { ...base("pulse"), pulse, noise: samplePair(this.pink, this.brown), result: "pulse" }
      }
      case "lanes":
        return { ...base("lanes"), result: this.right.listLanes().map((l) => l.id).join(","), lane: req.lane ?? null }
      case "ask":
        return this.ask(req)
      case "smoke":
        return this.runSmoke()
      default:
        return { ...base(req.action || ""), ok: false, error: "unknown_action" }
    }
  }

  /** Kotlin runSmoke parity: OO task left + symbol right + pool hit SYMBOLIC_FAST + pulse/noise. */
  runSmoke(): BrainResponse {
    const task = makeTask({ title: "smoke-oo-patch", kind: "PATCH", taskClass: "PATCH", lane: "build", payload: { hz: "10.0", glyph: "Σ" } })
    const sym = makeSymbol({ glyph: "Σ", lesson: "symbolic-first shard lock", lane: "build", hz: 10, mode: "PATCH", tags: ["Σ", "smoke"] })
    this.right.storeForTask(sym, "PATCH")
    const d = this.scheduler.decide({ lane: "build", hz: 10, mode: "PATCH", taskClass: "PATCH", glyph: "Σ" })
    this.left.postSync(task)
    const ok = d.badge === "SYMBOLIC_FAST" && d.symbol != null
    return {
      ...base("smoke"),
      ok,
      badge: d.badge,
      lead: d.lead,
      lane: d.lane,
      result: `a=post_oo;b=store_symbol;c=pool_hit=${d.badge};d=pulse+noise`,
      task,
      symbol: d.symbol,
      poolHit: ok,
      pulse: this.currentPulse(),
      noise: samplePair(this.pink, this.brown),
    }
  }

  /** Full dashboard snapshot for /brain. */
  async snapshot() {
    return {
      engine: "ts-port" as const,
      hold: HOLD,
      lattice_sync: false as const,
      modelMode: modelMode(),
      embedder: { id: this.lastEmbedderId, reason: this.lastEmbedderReason },
      poolPath: this.poolPath,
      pool: {
        size: this.pool.size(),
        learned: this.pool.learnedSize(),
        depthLimit: this.pool.depthLimit(),
        maxLearned: this.pool.maxLearned,
        keys: this.pool.keys(),
        entries: this.pool
          .all()
          .slice(-200)
          .map(({ vectors, ...rest }) => ({ ...rest, vectorIds: vectors ? Object.keys(vectors) : [] })),
      },
      metrics: this.metrics.snapshot(),
      decisions: this.decisions.slice(0, 50),
      events: this.bus.recent(60),
      lanes: this.right.listLanes(),
      leftGraphSize: this.left.graphSize(),
      pulse: this.currentPulse(),
    }
  }
}

// ---------------------------------------------------------------- process singleton for API routes
const g = globalThis as unknown as { __brainHemisphereRuntime?: BrainRuntime }
export function getBrainRuntime(): BrainRuntime {
  if (!g.__brainHemisphereRuntime) g.__brainHemisphereRuntime = new BrainRuntime()
  return g.__brainHemisphereRuntime
}
