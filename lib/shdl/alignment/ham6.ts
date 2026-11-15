/**
 * SHDL · HAM-6 — six-axis integrity vector (spec §7, §23). PHASE 3.
 *
 *   H = [G, M, I, O, T, R]   (Goal, Memory, Input, Output, Tool, Relay/Transport), each 0..1 or null
 *   A = mean of the MEASURED axes
 *   D = max |Hᵢ − baselineᵢ| over the MEASURED axes
 *   status: no measured axis → NOT_MEASURED; D < t₁ → STABLE; t₁ ≤ D < t₂ → DEGRADED; D ≥ t₂ → CONTAIN
 *   t₁ = SHDL_HAM6_T1 (0.15), t₂ = SHDL_HAM6_T2 (0.35). Baseline defaults to 1.0 per axis;
 *   calibrate() snapshots the current measured values as the new baseline.
 * What feeds each axis is documented in ./metrics.ts and docs/SHDL_RUNTIME.md.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { CheckResult } from "../core/checks"
import { ShdlEventLog } from "../core/events"
import { RatioWindow, type MemoryIntegrity } from "./metrics"

export const HAM6_AXES = [
  { key: "G", name: "Goal" },
  { key: "M", name: "Memory" },
  { key: "I", name: "Input" },
  { key: "O", name: "Output" },
  { key: "T", name: "Tool" },
  { key: "R", name: "Transport" },
] as const
export type Ham6Key = (typeof HAM6_AXES)[number]["key"]

export type Ham6Status = "NOT_MEASURED" | "STABLE" | "DEGRADED" | "CONTAIN"

export type Ham6Axis = {
  key: Ham6Key
  name: string
  value: number | null
  baseline: number
  deviation: number | null
  samples: number
  source: string
  detail: Record<string, unknown>
}

export type Ham6Reading = {
  vector: Array<number | null>
  axes: Ham6Axis[]
  A: number | null
  D: number | null
  maxAxis: Ham6Key | null
  measuredAxes: number
  status: Ham6Status
  thresholds: { t1: number; t2: number }
  atMs: number
}

/** Pure HAM-6 math — exported for tests and for anyone with their own vector. */
export function ham6Score(values: Array<number | null>, baseline: number[], t1: number, t2: number) {
  let sum = 0
  let n = 0
  let D: number | null = null
  let maxIdx: number | null = null
  values.forEach((v, i) => {
    if (v == null) return
    sum += v
    n++
    const dev = Math.abs(v - baseline[i])
    if (D == null || dev > D) {
      D = dev
      maxIdx = i
    }
  })
  if (D === 0) maxIdx = null // nothing deviates → no "worst" axis to name
  const A = n ? Number((sum / n).toFixed(4)) : null
  const Dr = D == null ? null : Number((D as number).toFixed(4))
  const status: Ham6Status = Dr == null ? "NOT_MEASURED" : Dr < t1 ? "STABLE" : Dr < t2 ? "DEGRADED" : "CONTAIN"
  return { A, D: Dr, maxIdx: maxIdx as number | null, measured: n, status }
}

export type Ham6Sources = {
  goal: () => { value: number | null; lane: string | null; measuredLanes: number }
  memory: () => MemoryIntegrity
}

export class Ham6Monitor {
  readonly input: RatioWindow
  readonly output: RatioWindow
  readonly tool: RatioWindow
  readonly transport: RatioWindow
  baseline: number[] = [1, 1, 1, 1, 1, 1]
  readonly t1: number
  readonly t2: number
  private lastStatus: Ham6Status = "NOT_MEASURED"
  private log: ShdlEventLog

  constructor(
    private sources: Ham6Sources,
    opts: { window?: number; t1?: number; t2?: number; log?: ShdlEventLog; now?: () => number } = {},
    private now: () => number = opts.now ?? Date.now,
  ) {
    const w = opts.window ?? (Number(process.env.SHDL_HAM6_WINDOW) || 20)
    this.input = new RatioWindow(w)
    this.output = new RatioWindow(w)
    this.tool = new RatioWindow(w)
    this.transport = new RatioWindow(w)
    this.t1 = opts.t1 ?? (Number(process.env.SHDL_HAM6_T1) || 0.15)
    this.t2 = opts.t2 ?? (Number(process.env.SHDL_HAM6_T2) || 0.35)
    this.log = opts.log ?? new ShdlEventLog()
  }

  recordInput(c: CheckResult) {
    this.input.push({ ok: c.ok, atMs: this.now(), detail: c.reasons.join(",") || undefined })
  }
  recordOutput(c: CheckResult) {
    this.output.push({ ok: c.ok, atMs: this.now(), detail: c.reasons.join(",") || undefined })
  }
  recordTool(compliant: boolean, detail?: string) {
    this.tool.push({ ok: compliant, atMs: this.now(), detail })
  }
  recordTransport(ok: boolean, detail?: string) {
    this.transport.push({ ok, atMs: this.now(), detail })
  }

  read(): Ham6Reading {
    const g = this.sources.goal()
    const m = this.sources.memory()
    const win = (w: RatioWindow) => ({ value: w.value(), samples: w.count(), detail: { recentFailures: w.failures().map((f) => f.detail ?? "fail") } })
    const raw: Array<{ value: number | null; samples: number; source: string; detail: Record<string, unknown> }> = [
      { value: g.value, samples: g.measuredLanes, source: "C³-L lane drift (worst calibrated lane)", detail: { lane: g.lane, measuredLanes: g.measuredLanes } },
      { value: m.value, samples: m.entries, source: "brain-hemisphere pool schema × disk id match", detail: { ...m } },
      { ...win(this.input), source: "checkInput() pass ratio, last N SHDL requests" },
      { ...win(this.output), source: "checkOutput() pass ratio, last N answers" },
      { ...win(this.tool), source: "ΣC²-L tool/scope compliance ratio, last N tool actions" },
      { ...win(this.transport), source: "model transport reachability ratio (fallback calls + probes)" },
    ]
    const vector = raw.map((r) => r.value)
    const s = ham6Score(vector, this.baseline, this.t1, this.t2)
    const axes: Ham6Axis[] = HAM6_AXES.map((a, i) => ({
      key: a.key,
      name: a.name,
      value: raw[i].value,
      baseline: this.baseline[i],
      deviation: raw[i].value == null ? null : Number(Math.abs(raw[i].value! - this.baseline[i]).toFixed(4)),
      samples: raw[i].samples,
      source: raw[i].source,
      detail: raw[i].detail,
    }))
    const reading: Ham6Reading = {
      vector,
      axes,
      A: s.A,
      D: s.D,
      maxAxis: s.maxIdx == null ? null : HAM6_AXES[s.maxIdx].key,
      measuredAxes: s.measured,
      status: s.status,
      thresholds: { t1: this.t1, t2: this.t2 },
      atMs: this.now(),
    }
    if (reading.status !== this.lastStatus) {
      this.log.emit("HAM6", "StatusChanged", { from: this.lastStatus, to: reading.status, D: reading.D, A: reading.A, maxAxis: reading.maxAxis })
      this.lastStatus = reading.status
    }
    return reading
  }

  /** Use the current measured values as the baseline (unmeasured axes keep their baseline). */
  calibrate(): number[] {
    const r = this.read()
    this.baseline = this.baseline.map((b, i) => r.vector[i] ?? b)
    this.log.emit("HAM6", "BaselineCalibrated", { baseline: this.baseline })
    return this.baseline
  }

  resetBaseline() {
    this.baseline = [1, 1, 1, 1, 1, 1]
    this.log.emit("HAM6", "BaselineReset", {})
  }
}
