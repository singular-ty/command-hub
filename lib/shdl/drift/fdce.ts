/**
 * SHDL · FDCE — Field Drift Containment Engine (spec §6, §24). PHASE 4.
 *
 * State machine (spec §24), one transition per step():
 *
 *   NORMAL ──(HAM-6 DEGRADED/CONTAIN or C³-L lane drift)──► DRIFT_DETECTED
 *   DRIFT_DETECTED ──► ISOLATE         drifting lanes are isolated: brain write-back is frozen in them;
 *                                      if HAM-6 = CONTAIN, write-back is frozen everywhere
 *   ISOLATE ──► RELOAD_ANCHORS         C³-L recenter() for each isolated lane → corrective context (feedback)
 *   RELOAD_ANCHORS ──► RECHECK
 *   RECHECK  waits for `recheckSamples` NEW processed requests (fresh evidence), then:
 *              stable (HAM-6 STABLE/NOT_MEASURED and no isolated lane drifting) ──► RELEASE ──► NORMAL
 *              unstable ──► HOLD     held lanes (or global hold) need Commander approval (ΣC²-L R8)
 *   HOLD     step() rechecks; stable → RELEASE. release(by) = Commander override → RELEASE.
 *
 * Feedback rather than destructive rewrite: FDCE never edits the pool or the model; it freezes
 * learning, re-centres lane anchors, and hands back corrective context.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { Ham6Reading } from "../alignment/ham6"
import { ShdlEventLog } from "../core/events"

export type FdceState = "NORMAL" | "DRIFT_DETECTED" | "ISOLATE" | "RELOAD_ANCHORS" | "RECHECK" | "RELEASE" | "HOLD"

export type FdceDeps = {
  readHam6: () => Ham6Reading
  driftingLanes: () => string[]
  recenter: (lane: string, reason: string) => { correctiveContext: string }
  /** Monotonic count of requests processed by SHDL (fresh-evidence clock for RECHECK). */
  evidence: () => number
  log?: ShdlEventLog
  now?: () => number
  recheckSamples?: number
}

export type FdceIncident = {
  id: number
  openedAtMs: number
  cause: { ham6Status: string; D: number | null; maxAxis: string | null; lanes: string[] }
  closedAtMs: number | null
  outcome: "released" | "commander_release" | null
}

export type FdceSnapshot = {
  state: FdceState
  isolatedLanes: string[]
  heldLanes: string[]
  globalHold: boolean
  learningFrozen: boolean
  correctiveContext: Record<string, string>
  recheck: { needed: number; seen: number } | null
  incident: FdceIncident | null
  incidents: FdceIncident[]
  transitions: number
}

export class FDCE {
  state: FdceState = "NORMAL"
  private isolated = new Set<string>()
  private held = new Set<string>()
  private globalHold = false
  private freezeAll = false
  private corrective: Record<string, string> = {}
  private evidenceMark = 0
  private incident: FdceIncident | null = null
  private history: FdceIncident[] = []
  private transitions = 0
  private nextId = 1
  private log: ShdlEventLog
  private now: () => number
  readonly recheckSamples: number

  constructor(private deps: FdceDeps) {
    this.log = deps.log ?? new ShdlEventLog()
    this.now = deps.now ?? Date.now
    this.recheckSamples = Math.max(1, deps.recheckSamples ?? (Number(process.env.SHDL_FDCE_RECHECK_SAMPLES) || 2))
  }

  private go(to: FdceState, data: Record<string, unknown> = {}) {
    const from = this.state
    this.state = to
    this.transitions++
    this.log.emit("FDCE", "Transition", { from, to, ...data })
  }

  private stable(r: Ham6Reading): boolean {
    const lanesDrifting = this.deps.driftingLanes().filter((l) => this.isolated.has(l) || this.held.has(l))
    return (r.status === "STABLE" || r.status === "NOT_MEASURED") && lanesDrifting.length === 0
  }

  /** Advance one transition. Returns the new state. */
  step(): FdceState {
    switch (this.state) {
      case "NORMAL": {
        const r = this.deps.readHam6()
        const lanes = this.deps.driftingLanes()
        if (r.status === "DEGRADED" || r.status === "CONTAIN" || lanes.length) {
          this.incident = {
            id: this.nextId++,
            openedAtMs: this.now(),
            cause: { ham6Status: r.status, D: r.D, maxAxis: r.maxAxis, lanes },
            closedAtMs: null,
            outcome: null,
          }
          this.go("DRIFT_DETECTED", { incident: this.incident.id, cause: this.incident.cause })
        }
        break
      }
      case "DRIFT_DETECTED": {
        const cause = this.incident!.cause
        for (const l of cause.lanes) this.isolated.add(l)
        this.freezeAll = cause.ham6Status === "CONTAIN"
        this.go("ISOLATE", { isolatedLanes: [...this.isolated], learningFrozenEverywhere: this.freezeAll })
        break
      }
      case "ISOLATE": {
        for (const l of this.isolated) this.corrective[l] = this.deps.recenter(l, `fdce_incident_${this.incident?.id}`).correctiveContext
        this.go("RELOAD_ANCHORS", { recentered: [...this.isolated] })
        break
      }
      case "RELOAD_ANCHORS": {
        this.evidenceMark = this.deps.evidence()
        this.go("RECHECK", { awaitingSamples: this.recheckSamples })
        break
      }
      case "RECHECK": {
        // an isolated lane drifting again is an immediate fail
        const again = this.deps.driftingLanes().filter((l) => this.isolated.has(l))
        if (again.length) {
          for (const l of again) this.held.add(l)
          this.go("HOLD", { reason: "drift_recurred", heldLanes: [...this.held] })
          break
        }
        if (this.deps.evidence() - this.evidenceMark < this.recheckSamples) break // waiting for fresh evidence
        const r = this.deps.readHam6()
        if (this.stable(r)) this.go("RELEASE", { ham6: r.status, D: r.D })
        else {
          if (this.isolated.size) for (const l of this.isolated) this.held.add(l)
          else this.globalHold = true
          this.go("HOLD", { reason: "recheck_unstable", ham6: r.status, D: r.D, maxAxis: r.maxAxis, heldLanes: [...this.held], globalHold: this.globalHold })
        }
        break
      }
      case "HOLD": {
        const r = this.deps.readHam6()
        if (this.stable(r)) this.go("RELEASE", { ham6: r.status, D: r.D, from: "hold_recheck" })
        break
      }
      case "RELEASE": {
        this.close("released")
        this.go("NORMAL")
        break
      }
    }
    return this.state
  }

  /** Step until the machine stops moving (or `max` steps). */
  run(max = 10): FdceState[] {
    const seen: FdceState[] = []
    for (let i = 0; i < max; i++) {
      const before = this.state
      const after = this.step()
      if (after === before) break
      seen.push(after)
    }
    return seen
  }

  /** Commander override from HOLD (or any non-NORMAL state). */
  release(by: string): boolean {
    if (this.state === "NORMAL") return false
    this.log.emit("FDCE", "CommanderRelease", { by, from: this.state })
    this.go("RELEASE", { by })
    this.close("commander_release")
    this.go("NORMAL")
    return true
  }

  private close(outcome: "released" | "commander_release") {
    if (this.incident) {
      this.incident.closedAtMs = this.now()
      this.incident.outcome = outcome
      this.history.unshift(this.incident)
      if (this.history.length > 50) this.history.pop()
    }
    this.incident = null
    this.isolated.clear()
    this.held.clear()
    this.globalHold = false
    this.freezeAll = false
    this.corrective = {}
  }

  /** Should write-back learning be skipped for this lane right now? */
  learningFrozen(lane: string): boolean {
    return this.freezeAll || this.globalHold || this.isolated.has(lane) || this.held.has(lane)
  }

  correctiveFor(lane: string): string | null {
    return this.corrective[lane] ?? null
  }

  isolatedLanes() {
    return [...this.isolated]
  }
  heldLanes() {
    return [...this.held]
  }
  hold() {
    return this.globalHold
  }

  snapshot(): FdceSnapshot {
    return {
      state: this.state,
      isolatedLanes: this.isolatedLanes(),
      heldLanes: this.heldLanes(),
      globalHold: this.globalHold,
      learningFrozen: this.freezeAll,
      correctiveContext: { ...this.corrective },
      recheck: this.state === "RECHECK" ? { needed: this.recheckSamples, seen: this.deps.evidence() - this.evidenceMark } : null,
      incident: this.incident,
      incidents: this.history.slice(0, 20),
      transitions: this.transitions,
    }
  }
}
