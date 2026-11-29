/**
 * CorpusCallosum (bus), LeftHemisphere (OO tasking), RightHemisphere (sigma lanes + symbols),
 * PrefrontalScheduler — TS port of the Kotlin ty.brain classes.
 * Kotlin uses coroutines/Channels; Node is single-threaded, so the bus is a synchronous ring buffer
 * and the left worker processes tasks on a microtask. Observable behaviour (events, badges, results) matches.
 */
import { randomUUID } from "node:crypto"
import { fibShardSize, isConstructive, PHI } from "./pulseMath"
import type { MultiDimPool } from "./pool"
import type { BusEvent, MatchKind, PathBadge, SigmaLaneState, SymbolGlyph, TaskObject, TimedBusEvent } from "./types"

export class CorpusCallosum {
  private ring: TimedBusEvent[] = []
  private seq = 0
  private listeners = new Set<(e: TimedBusEvent) => void>()
  constructor(readonly capacity = Math.max(fibShardSize(8), 200)) {}

  emit(event: BusEvent): TimedBusEvent {
    const e = { ...event, atMs: Date.now(), seq: ++this.seq } as TimedBusEvent
    this.ring.push(e)
    while (this.ring.length > this.capacity) this.ring.shift()
    for (const l of this.listeners) {
      try {
        l(e)
      } catch {
        /* listener errors never break the bus */
      }
    }
    return e
  }

  /** Kotlin tryEmit — always succeeds here (DROP_OLDEST ring). */
  tryEmit(event: BusEvent): boolean {
    this.emit(event)
    return true
  }

  on(fn: (e: TimedBusEvent) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  recent(limit = 50, type?: BusEvent["type"]): TimedBusEvent[] {
    const src = type ? this.ring.filter((e) => e.type === type) : this.ring
    return src.slice(-limit).reverse()
  }
}

export function makeTask(p: Partial<TaskObject> = {}): TaskObject {
  return {
    id: p.id || randomUUID(),
    kind: p.kind ?? "OO_TASK",
    title: p.title ?? "",
    payload: p.payload ?? {},
    taskClass: p.taskClass ?? "BUILD",
    lane: p.lane ?? "build",
    priority: p.priority ?? 5,
    parentId: p.parentId ?? null,
    createdAtMs: p.createdAtMs ?? Date.now(),
  }
}

export class LeftHemisphere {
  private graph = new Map<string, TaskObject>()
  readonly results = new Map<string, { result: string; badge: PathBadge }>()
  constructor(
    private bus: CorpusCallosum,
    private pool: MultiDimPool,
  ) {}

  /** Kotlin postBlocking: record, emit TaskPosted, process asynchronously. */
  post(task: TaskObject): TaskObject {
    this.graph.set(task.id, task)
    this.bus.tryEmit({ type: "TaskPosted", task })
    queueMicrotask(() => this.process(task))
    return task
  }

  /** Synchronous variant used by tests/smoke so results are observable immediately. */
  postSync(task: TaskObject): { result: string; badge: PathBadge } {
    this.graph.set(task.id, task)
    this.bus.tryEmit({ type: "TaskPosted", task })
    return this.process(task)
  }

  process(task: TaskObject): { result: string; badge: PathBadge } {
    const kind = task.kind
    const result =
      kind === "PATCH"
        ? `patched:${task.title || task.id}`
        : kind === "TRIAGE"
          ? `triaged:priority=${task.priority}:${task.title}`
          : kind === "OO_TASK" || !kind
            ? `oo_done:${task.title || task.taskClass}`
            : `left_ack:${kind}`
    const hz = Number(task.payload?.hz)
    const hit = this.pool.lookup(task.lane, Number.isFinite(hz) && task.payload?.hz ? hz : 7.83, task.taskClass, task.taskClass)
    const badge: PathBadge = hit ? "SYMBOLIC_FAST" : "TOKEN_FALLBACK"
    const out = hit ? `symbolic:${hit.glyph}:${hit.lesson.slice(0, 120)}` : result
    this.bus.emit({ type: "TaskDone", taskId: task.id, result: out, badge })
    const r = { result: out, badge }
    this.results.set(task.id, r)
    return r
  }

  get(id: string) {
    return this.graph.get(id) ?? null
  }
  graphSize() {
    return this.graph.size
  }
  childrenOf(parentId: string) {
    return [...this.graph.values()].filter((t) => t.parentId === parentId)
  }
  /** Forget task objects/results a constellation created (return-to-self). */
  release(ids: string[]): number {
    let n = 0
    for (const id of ids) {
      if (this.graph.delete(id)) n++
      this.results.delete(id)
    }
    return n
  }
}

/** Task-mode style labels only — not medical/chakra healing. Same table as Kotlin defaultLanes(). */
export function defaultLanes(): SigmaLaneState[] {
  return [
    { id: "focus", mode: "FOCUS", band: "beta", hz: 18.0, description: "OO triage / sharp tasking", drift: 0 },
    { id: "build", mode: "BUILD", band: "alpha", hz: 10.0, description: "construct / patch", drift: 0 },
    { id: "empathy", mode: "EMPATHY", band: "theta", hz: 6.0, description: "comms tone lane", drift: 0 },
    { id: "defense", mode: "DEFENSE", band: "beta", hz: 20.0, description: "guard / harden", drift: 0 },
    { id: "creative", mode: "CREATIVE", band: "alpha", hz: 8.0, description: "symbol invent", drift: 0 },
    { id: "comms", mode: "COMMS", band: "beta", hz: 15.0, description: "operator bridge", drift: 0 },
    { id: "crown", mode: "CROWN", band: "gamma", hz: 40.0, description: "scheduler overview", drift: 0 },
  ]
}

export class RightHemisphere {
  private lanes = new Map<string, SigmaLaneState>()
  private base = new Map<string, number>()
  private glyphIndex = new Map<string, SymbolGlyph>()
  constructor(
    private bus: CorpusCallosum,
    private pool: MultiDimPool,
  ) {
    for (const l of defaultLanes()) {
      this.lanes.set(l.id, l)
      this.base.set(l.id, l.hz)
    }
  }

  /**
   * Resonance/drift on a pulse tick. Kotlin original: destructive phase → hz = hz·φ/2 (clamped 1..40),
   * which decays to 1 Hz over repeated ticks. Bounded variant (both engines): if the retuned hz falls
   * below base/φ it snaps back to the lane's base hz.
   */
  onPulse(laneId: string, phase: number): void {
    const lane = this.lanes.get(laneId)
    if (!lane) return
    const constructive = isConstructive(phase)
    this.bus.emit({ type: "Resonance", lane: lane.id, phase, constructive })
    if (!constructive) {
      const from = lane.hz
      const baseHz = this.base.get(lane.id) ?? from
      let to = Math.min(40, Math.max(1, (from * PHI) / 2))
      if (to < baseHz / PHI) to = baseHz
      this.lanes.set(lane.id, { ...lane, hz: to, drift: lane.drift + 0.01 })
      this.bus.emit({ type: "DriftRetune", lane: lane.id, fromHz: from, toHz: to })
    }
  }

  store(symbol: SymbolGlyph): SymbolGlyph {
    const stored = this.pool.put(symbol)
    this.glyphIndex.set(symbol.glyph, stored)
    this.bus.tryEmit({ type: "SymbolStored", symbol: stored })
    return stored
  }

  storeForTask(symbol: SymbolGlyph, taskClass: string): SymbolGlyph {
    const stored = this.pool.putForTask(symbol, taskClass)
    this.glyphIndex.set(symbol.glyph, stored)
    this.bus.tryEmit({ type: "SymbolStored", symbol: stored })
    return stored
  }

  /** Rebuild the glyph index after loading a persisted pool. */
  reindex(all: SymbolGlyph[]) {
    this.glyphIndex.clear()
    for (const s of [...all].reverse()) this.glyphIndex.set(s.glyph, s)
  }

  recall(glyph?: string | null, lane?: string | null, limit = 12): SymbolGlyph[] {
    if (glyph) {
      const byGlyph = this.pool.recallByGlyph(glyph, limit)
      if (byGlyph.length) return byGlyph
      const g = this.glyphIndex.get(glyph)
      if (g) return [g]
    }
    if (lane) return [...this.glyphIndex.values()].filter((s) => s.lane === lane).slice(0, limit)
    return [...this.glyphIndex.values()].slice(0, limit)
  }

  setLane(id: string, hz?: number, mode?: string): SigmaLaneState | null {
    const cur = this.lanes.get(id)
    if (!cur) return null
    const next = { ...cur, hz: hz ?? cur.hz, mode: mode ?? cur.mode, drift: 0 }
    this.lanes.set(id, next)
    return next
  }

  getLane(id: string) {
    return this.lanes.get(id) ?? null
  }
  baseHzMap(): Map<string, number> {
    return new Map(this.base)
  }
  /** Return-to-self for lanes: snap Hz back to base and zero drift. Returns lane ids touched. */
  rebaseline(ids?: string[] | null): string[] {
    const touched: string[] = []
    for (const [id, cur] of this.lanes) {
      if (ids && !ids.includes(id)) continue
      const b = this.base.get(id)
      if (b === undefined) continue
      if (cur.hz !== b || cur.drift !== 0) {
        this.lanes.set(id, { ...cur, hz: b, drift: 0 })
        touched.push(id)
      }
    }
    return touched.sort()
  }
  listLanes() {
    return [...this.lanes.values()].sort((a, b) => a.id.localeCompare(b.id))
  }
}

export type Decision = {
  lead: "LEFT" | "RIGHT"
  lane: string
  badge: PathBadge
  reason: string
  symbol: SymbolGlyph | null
  match: MatchKind
}

const LEFT_CLASSES = new Set(["PATCH", "TRIAGE", "BUILD", "DEFENSE"])

export class PrefrontalScheduler {
  constructor(
    private bus: CorpusCallosum,
    private pool: MultiDimPool,
    private left: LeftHemisphere,
    private right: RightHemisphere,
  ) {}

  decide(o: { lane?: string; hz?: number; mode?: string; taskClass?: string; glyph?: string | null; preferOo?: boolean } = {}): Decision {
    const lane = o.lane ?? "build"
    const taskClass = o.taskClass ?? "BUILD"
    const hit = this.pool.lookupWithKind(lane, o.hz ?? 7.83, o.mode ?? "BUILD", taskClass, o.glyph ?? null)
    let d: Decision
    if (hit) {
      d = { lead: "RIGHT", lane, badge: "SYMBOLIC_FAST", reason: `pool_hit:${hit.symbol.glyph}`, symbol: hit.symbol, match: hit.kind }
    } else {
      const lead = o.preferOo || LEFT_CLASSES.has(taskClass) ? "LEFT" : "RIGHT"
      d = { lead, lane, badge: "TOKEN_FALLBACK", reason: `no_pool_hit;lead=${lead}`, symbol: null, match: "none" }
    }
    this.bus.tryEmit({ type: "ScheduleDecision", lead: d.lead, lane: d.lane, badge: d.badge, reason: d.reason, match: d.match })
    return d
  }

  scheduleTask(task: TaskObject): Decision {
    const hz = Number(task.payload?.hz)
    const d = this.decide({
      lane: task.lane,
      hz: task.payload?.hz && Number.isFinite(hz) ? hz : (this.right.getLane(task.lane)?.hz ?? 7.83),
      mode: task.taskClass,
      taskClass: task.taskClass,
      glyph: task.payload?.glyph ?? null,
      preferOo: true,
    })
    this.left.post(task)
    return d
  }
}
