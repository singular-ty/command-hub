/**
 * SHDL · C³-L — Cognitive Channel Constraint Layer (spec §3, §26). PHASE 1.
 *
 * What it does (all measured, nothing simulated):
 *  1. assign(): picks a lane for a task — the explicit lane if valid, else the lane whose
 *     seed text is most similar (cosine) to the task text. Scores are returned.
 *  2. observe(): measures pattern drift of an observed exchange (query + answer) against the
 *     lane's baseline centroid:  drift = 1 − cos(observation, centroid).
 *       • calibration phase A: the first K = `calibrationSamples` observations build the centroid
 *         (mean of their vectors), which is then frozen (the anchor).
 *       • calibration phase B: the next K observations are measured against the frozen centroid;
 *         their mean drift is the calibrated spread (an out-of-sample estimate of normal drift).
 *       • after calibration the lane's current drift is the mean of the last `window` drifts.
 *       • excess = max(0, currentDrift − calibratedSpread). Drift is DETECTED when excess > margin
 *         (lane.driftMargin, or the embedder default: model 0.10, local lexical 0.06).
 *  3. recenter(): re-centering action — clears the drift window (reloads the anchor), counts the
 *     recenter, and returns the lane's constraint text as corrective context (feedback, no rewrite).
 *
 * Vectors: any brain-hemisphere Embedder. The engine passes the one brain-hemisphere picks
 * (ollama:nomic-embed-text when local Ollama has it, else local-hashed-ngram-v1 = lexical only).
 * One C³-L instance is bound to ONE embedder id so baselines are never compared across vector spaces.
 * If the embedder errors, the observation is returned with error set and drift NOT measured.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { cosine, localEmbedder, type Embedder } from "@/lib/brain-hemisphere/embedder"
import { ShdlEventLog } from "../core/events"
import { DEFAULT_LANES, type CognitiveLane } from "./lanes"
import { OPTICAL_LANE, validateOpticalMessage, type OpticalMessage, type OpticalObservation } from "./optical"

export type C3LOptions = {
  lanes?: CognitiveLane[]
  embedder?: Embedder
  calibrationSamples?: number
  window?: number
  /** Minimum classifier similarity to accept an inferred lane; below it → defaultLane. */
  minAssignScore?: number
  /** Drift margin for lanes whose driftMargin is null. */
  defaultMargin?: number
  defaultLane?: string
  log?: ShdlEventLog
  /** Accept `fixture: true` optical messages (TESTS ONLY; still labelled source "fixture"). */
  acceptFixtures?: boolean
  /** Optical drift margin (SHDL_OPTICAL_MARGIN, default 0.10). */
  opticalMargin?: number
}

export type LaneAssignment = {
  lane: string
  how: "explicit" | "classified" | "default"
  scores: Array<{ lane: string; score: number }>
  rejectedExplicit?: string
}

export type DriftObservation = {
  lane: string
  drift: number
  calibrated: boolean
  currentDrift: number | null
  calibratedSpread: number | null
  excess: number | null
  detected: boolean
  samples: number
  error?: string
}

export type LaneRuntimeState = {
  id: string
  purpose: string
  restricted: boolean
  driftMargin: number
  allowedTools: string[]
  allowedMemoryScopes: string[]
  rftlProfile: string
  observations: number
  calibrated: boolean
  calibrationProgress: string
  calibratedSpread: number | null
  currentDrift: number | null
  excess: number | null
  detected: boolean
  recenters: number
  lastObservedAtMs: number | null
}

export type C3LSnapshot = {
  embedderId: string
  lanes: Array<{ id: string; calVecs: number[][]; spreadDrifts: number[]; centroid: number[] | null; spread: number | null; window: number[]; observations: number; recenters: number; lastObservedAtMs: number | null }>
}

type LaneState = {
  lane: CognitiveLane
  calVecs: number[][]
  spreadDrifts: number[]
  centroid: number[] | null
  spread: number | null
  window: number[]
  observations: number
  recenters: number
  lastObservedAtMs: number | null
}

function normalize(v: number[]): number[] {
  let n = 0
  for (const x of v) n += x * x
  n = Math.sqrt(n)
  return n > 0 ? v.map((x) => x / n) : v.slice()
}

function meanVec(vs: number[][]): number[] {
  const out = new Array(vs[0].length).fill(0)
  for (const v of vs) for (let i = 0; i < v.length; i++) out[i] += v[i]
  return normalize(out.map((x) => x / vs.length))
}

const r4 = (x: number) => Number(x.toFixed(4))


export class C3L {
  readonly embedderId: string
  readonly calibrationSamples: number
  readonly windowSize: number
  readonly minAssignScore: number
  readonly defaultMargin: number
  readonly defaultLane: string
  readonly embedder: Embedder
  private states = new Map<string, LaneState>()
  private seedVecs = new Map<string, number[]>()
  private seeded: Promise<void> | null = null
  private optical: OpticalObservation | null = null
  private opticalRejected = 0
  private opticalRecenters = 0
  readonly acceptFixtures: boolean
  readonly opticalMargin: number
  private log: ShdlEventLog
  private now: () => number

  constructor(opts: C3LOptions = {}, now: () => number = Date.now) {
    this.embedder = opts.embedder ?? localEmbedder
    this.embedderId = this.embedder.id
    this.calibrationSamples = Math.max(1, opts.calibrationSamples ?? (Number(process.env.SHDL_C3L_CALIBRATION) || 3))
    this.windowSize = Math.max(1, opts.window ?? (Number(process.env.SHDL_C3L_WINDOW) || 3))
    this.minAssignScore = opts.minAssignScore ?? (this.embedder.kind === "model" ? 0.3 : 0.08)
    this.defaultMargin = opts.defaultMargin ?? (Number(process.env.SHDL_C3L_MARGIN) || (this.embedder.kind === "model" ? 0.1 : 0.06))
    this.defaultLane = opts.defaultLane ?? "build"
    this.log = opts.log ?? new ShdlEventLog()
    this.now = now
    this.acceptFixtures = opts.acceptFixtures === true
    this.opticalMargin = opts.opticalMargin ?? (Number(process.env.SHDL_OPTICAL_MARGIN) || 0.1)
    for (const lane of opts.lanes ?? DEFAULT_LANES) {
      this.states.set(lane.id, { lane, calVecs: [], spreadDrifts: [], centroid: null, spread: null, window: [], observations: 0, recenters: 0, lastObservedAtMs: null })
    }
    if (!this.states.has(this.defaultLane)) throw new Error(`c3l_default_lane_missing:${this.defaultLane}`)
  }

  /** Serializable calibration state (companion header persistence). Restorable only into the same embedder. */
  calibrationSnapshot(): C3LSnapshot {
    return {
      embedderId: this.embedderId,
      lanes: [...this.states.entries()].map(([id, s]) => ({ id, calVecs: s.calVecs, spreadDrifts: s.spreadDrifts, centroid: s.centroid, spread: s.spread, window: s.window, observations: s.observations, recenters: s.recenters, lastObservedAtMs: s.lastObservedAtMs })),
    }
  }

  /** Restore a snapshot taken by calibrationSnapshot(). Different embedder / unknown lanes are skipped. Returns lanes restored. */
  restoreCalibration(snap: C3LSnapshot | null | undefined): number {
    if (!snap || snap.embedderId !== this.embedderId || !Array.isArray(snap.lanes)) return 0
    let n = 0
    for (const l of snap.lanes) {
      const s = this.states.get(l.id)
      if (!s) continue
      s.calVecs = l.calVecs ?? []
      s.spreadDrifts = l.spreadDrifts ?? []
      s.centroid = l.centroid ?? null
      s.spread = l.spread ?? null
      s.window = l.window ?? []
      s.observations = l.observations ?? 0
      s.recenters = l.recenters ?? 0
      s.lastObservedAtMs = l.lastObservedAtMs ?? null
      n++
    }
    return n
  }

  getLane(id: string): CognitiveLane | null {
    return this.states.get(id)?.lane ?? null
  }

  laneIds(): string[] {
    return [...this.states.keys()]
  }

  private async embedOne(text: string): Promise<number[]> {
    const [v] = await this.embedder.embed([text || " "])
    return v
  }

  private ensureSeeds(): Promise<void> {
    if (!this.seeded) {
      const lanes = [...this.states.values()].map((s) => s.lane)
      this.seeded = this.embedder
        .embed(lanes.map((l) => `${l.purpose}. ${l.seed}`))
        .then((vs) => lanes.forEach((l, i) => this.seedVecs.set(l.id, vs[i])))
        .catch((e) => {
          this.seeded = null
          throw e
        })
    }
    return this.seeded
  }

  /** Lane assignment (spec: TASK CLASSIFIER → C³-L). Explicit valid lane wins; else nearest seed. */
  async assign(text: string, explicitLane?: string | null): Promise<LaneAssignment> {
    let scores: Array<{ lane: string; score: number }> = []
    let v: number[] | null = null
    try {
      await this.ensureSeeds()
      v = await this.embedOne(text)
    } catch (e) {
      this.log.emit("C3L", "EmbedderError", { stage: "assign", embedder: this.embedderId, error: e instanceof Error ? e.message : String(e) })
    }
    const qv = v
    if (qv)
      scores = [...this.seedVecs.entries()]
        .filter(([id]) => !this.states.get(id)!.lane.restricted)
        .map(([lane, sv]) => ({ lane, score: r4(cosine(qv, sv)) }))
        .sort((a, b) => b.score - a.score)
    let out: LaneAssignment
    if (explicitLane && this.states.has(explicitLane)) out = { lane: explicitLane, how: "explicit", scores }
    else {
      const top = scores[0]
      out =
        top && top.score >= this.minAssignScore
          ? { lane: top.lane, how: "classified", scores }
          : { lane: this.defaultLane, how: "default", scores }
      if (explicitLane) out.rejectedExplicit = explicitLane
    }
    this.log.emit("C3L", "LaneAssigned", { lane: out.lane, how: out.how, top: scores.slice(0, 3), rejectedExplicit: out.rejectedExplicit ?? null })
    return out
  }

  /** Measure drift of one observed exchange in `laneId`. */
  async observe(laneId: string, text: string): Promise<DriftObservation> {
    const st = this.states.get(laneId)
    if (!st) throw new Error(`c3l_unknown_lane:${laneId}`)
    let v: number[]
    try {
      v = await this.embedOne(text)
    } catch (e) {
      const error = `embedder_error:${e instanceof Error ? e.message : String(e)}`
      this.log.emit("C3L", "EmbedderError", { stage: "observe", lane: laneId, embedder: this.embedderId, error })
      const d = this.laneDrift(st)
      return { lane: laneId, drift: NaN, calibrated: st.spread != null, currentDrift: d.currentDrift, calibratedSpread: st.spread, excess: d.excess, detected: d.detected, samples: st.observations, error }
    }
    st.observations++
    st.lastObservedAtMs = this.now()
    // calibration phase A: build the centroid from the first K observations
    if (!st.centroid) {
      st.calVecs.push(v)
      const c = meanVec(st.calVecs)
      const drift = r4(1 - cosine(v, c))
      if (st.calVecs.length >= this.calibrationSamples) {
        st.centroid = c
        st.calVecs = []
        this.log.emit("C3L", "LaneCentroidFrozen", { lane: laneId, samples: this.calibrationSamples, embedder: this.embedderId })
      }
      return { lane: laneId, drift, calibrated: false, currentDrift: null, calibratedSpread: null, excess: null, detected: false, samples: st.observations }
    }
    // calibration phase B: out-of-sample drift of the next K observations vs the frozen centroid = spread
    if (st.spread == null) {
      const drift = r4(1 - cosine(v, st.centroid))
      st.spreadDrifts.push(drift)
      if (st.spreadDrifts.length >= this.calibrationSamples) {
        st.spread = r4(st.spreadDrifts.reduce((a, b) => a + b, 0) / st.spreadDrifts.length)
        st.spreadDrifts = []
        this.log.emit("C3L", "LaneCalibrated", { lane: laneId, spread: st.spread, samples: 2 * this.calibrationSamples, embedder: this.embedderId })
      }
      return { lane: laneId, drift, calibrated: false, currentDrift: null, calibratedSpread: st.spread, excess: null, detected: false, samples: st.observations }
    }
    const drift = r4(1 - cosine(v, st.centroid))
    st.window.push(drift)
    if (st.window.length > this.windowSize) st.window.shift()
    const s = this.laneDrift(st)
    const obs: DriftObservation = {
      lane: laneId,
      drift,
      calibrated: true,
      currentDrift: s.currentDrift,
      calibratedSpread: st.spread,
      excess: s.excess,
      detected: s.detected,
      samples: st.observations,
    }
    this.log.emit("C3L", s.detected ? "DriftDetected" : "DriftMeasured", { lane: laneId, drift, currentDrift: s.currentDrift, excess: s.excess, margin: this.margin(st.lane) })
    return obs
  }

  private laneDrift(st: LaneState): { currentDrift: number | null; excess: number | null; detected: boolean } {
    if (!st.centroid || st.spread == null || st.window.length === 0) return { currentDrift: null, excess: null, detected: false }
    const currentDrift = r4(st.window.reduce((a, b) => a + b, 0) / st.window.length)
    const excess = r4(Math.max(0, currentDrift - (st.spread ?? 0)))
    return { currentDrift, excess, detected: excess > this.margin(st.lane) }
  }

  margin(lane: CognitiveLane): number {
    return lane.driftMargin ?? this.defaultMargin
  }

  /** Re-centering action: reload the anchor (clear the drift window) and return corrective context. */
  recenter(laneId: string, reason = "operator"): { lane: string; correctiveContext: string; recenters: number; previousDrift: number | null } {
    if (laneId === OPTICAL_LANE) {
      const prev = this.optical?.currentDrift ?? null
      if (this.optical) this.optical = { ...this.optical, detected: false, currentDrift: null, excess: null }
      this.opticalRecenters++
      this.log.emit("C3L", "LaneRecentered", { lane: laneId, reason, previousDrift: prev, recenters: this.opticalRecenters })
      return { lane: laneId, correctiveContext: "λ-tier optical lane: re-run the calibration sweep and re-lock the interferometer before trusting new symbols.", recenters: this.opticalRecenters, previousDrift: prev }
    }
    const st = this.states.get(laneId)
    if (!st) throw new Error(`c3l_unknown_lane:${laneId}`)
    const prev = this.laneDrift(st).currentDrift
    st.window = []
    st.recenters++
    const correctiveContext = `Lane ${st.lane.id} — ${st.lane.purpose}. Constraints: ${st.lane.systemConstraints.join(" ")}`
    this.log.emit("C3L", "LaneRecentered", { lane: laneId, reason, previousDrift: prev, recenters: st.recenters })
    return { lane: laneId, correctiveContext, recenters: st.recenters, previousDrift: prev }
  }

  /** Drifting lanes right now (calibrated + excess over margin). */
  driftingLanes(): string[] {
    const lanes = [...this.states.values()].filter((s) => this.laneDrift(s).detected).map((s) => s.lane.id)
    // optical drift counts only when it came from a sensor ("measured") or, in tests, a labelled fixture
    if (this.optical?.detected && this.optical.source !== "not_measured") lanes.push(OPTICAL_LANE)
    return lanes
  }

  /**
   * Ingest one optical drift message (Phase 9 proposed interface). Validates schema + payload hash,
   * re-derives excess/detected with C³-L's own margin, and labels the source. Fail closed.
   */
  ingestOptical(msg: unknown): { ok: true; observation: OpticalObservation } | { ok: false; errors: string[] } {
    const v = validateOpticalMessage(msg)
    const m = msg as OpticalMessage
    if (v.ok && m.fixture === true && !this.acceptFixtures) v.errors.push("fixture_rejected")
    if (!v.ok || v.errors.length) {
      this.opticalRejected++
      this.log.emit("C3L", "OpticalRejected", { errors: v.errors.slice(0, 8) })
      return { ok: false, errors: v.errors }
    }
    const p = m.payload
    const excess = p.currentDrift == null || p.calibratedSpread == null || !p.calibrated ? null : r4(Math.max(0, p.currentDrift - p.calibratedSpread))
    const detected = excess != null && excess > this.opticalMargin
    const obs: OpticalObservation = {
      lane: OPTICAL_LANE,
      source: m.fixture === true ? "fixture" : "measured",
      drift: p.drift,
      calibrated: p.calibrated,
      currentDrift: p.currentDrift,
      calibratedSpread: p.calibratedSpread,
      excess,
      detected,
      senderDetected: p.detected,
      samples: p.samples,
      optical: p.optical,
      envelope: { type: m.type, nodeId: m.source.nodeId, timestamp: m.timestamp, run_id: m.run_id, config_sha256: m.config_sha256, payload_hash: m.payload_hash, hashMethod: v.hashMethod! },
      receivedAtMs: this.now(),
    }
    this.optical = obs
    this.log.emit("C3L", detected ? "OpticalDriftDetected" : "OpticalSample", {
      source: obs.source,
      nodeId: m.source.nodeId,
      rail: p.optical.rail,
      delta_nm: p.optical.delta_nm,
      excess,
      detected,
      senderDetected: p.detected,
      envelopeType: m.type,
    })
    return { ok: true, observation: obs }
  }

  /** Optical channel state for HAM-6 / UI. source "not_measured" until a valid sensor message arrives. */
  opticalState(): { source: "not_measured" | "measured" | "fixture"; observation: OpticalObservation | null; rejected: number; margin: number; recenters: number } {
    return { source: this.optical?.source ?? "not_measured", observation: this.optical, rejected: this.opticalRejected, margin: this.opticalMargin, recenters: this.opticalRecenters }
  }

  /**
   * Goal-integrity input for HAM-6: per calibrated lane with a measured window,
   * goal = clamp(1 − excess / (2·margin)) — so goal 0.5 is exactly the drift-detection point.
   * Returns the worst lane (min) or null if no lane is measured.
   */
  goalIntegrity(): { value: number | null; lane: string | null; measuredLanes: number } {
    let worst: { value: number; lane: string } | null = null
    let n = 0
    for (const s of this.states.values()) {
      const d = this.laneDrift(s)
      if (d.excess == null) continue
      n++
      const g = r4(Math.min(1, Math.max(0, 1 - d.excess / (2 * this.margin(s.lane)))))
      if (!worst || g < worst.value) worst = { value: g, lane: s.lane.id }
    }
    return { value: worst?.value ?? null, lane: worst?.lane ?? null, measuredLanes: n }
  }

  snapshot(): LaneRuntimeState[] {
    return [...this.states.values()].map((s) => {
      const d = this.laneDrift(s)
      return {
        id: s.lane.id,
        purpose: s.lane.purpose,
        restricted: s.lane.restricted,
        driftMargin: this.margin(s.lane),
        allowedTools: s.lane.allowedTools,
        allowedMemoryScopes: s.lane.allowedMemoryScopes,
        rftlProfile: s.lane.rftlProfile,
        observations: s.observations,
        calibrated: s.spread != null,
        calibrationProgress:
          s.spread != null
            ? "done"
            : s.centroid
              ? `spread ${s.spreadDrifts.length}/${this.calibrationSamples}`
              : `centroid ${s.calVecs.length}/${this.calibrationSamples}`,
        calibratedSpread: s.spread,
        currentDrift: d.currentDrift,
        excess: d.excess,
        detected: d.detected,
        recenters: s.recenters,
        lastObservedAtMs: s.lastObservedAtMs,
      }
    })
  }
}
