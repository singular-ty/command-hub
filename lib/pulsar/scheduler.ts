/**
 * Pulsar scheduler. Missed instants coalesce to the latest due one.
 * A claim and its cursor advance are one state-file write, before dispatch is awaited.
 * Overlap is the set of runs this process is still dispatching.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import crypto from "node:crypto"
import type { ArtifactReference, ModelCapability, PrivacyPolicy } from "@/lib/compute-fabric/types"
import { nextCron, parseCron } from "./cron"
import { dispatchFabricJob } from "./dispatch"
import { emitPulsarEvent } from "./events"
import { gateSchedule } from "./gate"
import { loadState, saveState } from "./store"
import type {
  CreateScheduleInput,
  DispatchResult,
  Env,
  PulsarCtx,
  PulsarRun,
  PulsarSchedule,
  PulsarState,
} from "./types"

const CAPABILITIES = new Set<ModelCapability>([
  "text", "reasoning", "code", "vision", "audio-input", "speech-to-text", "image-generation", "embedding", "multimodal",
])
const IDENT = /^[a-z][a-z0-9._-]{0,63}$/
const MAX_INTERVAL = 366 * 24 * 60 * 60 * 1000
const liveDispatch = new Set<string>()

type DuePlan =
  | { action: "none" }
  | { action: "drop"; first: number; through: number; count: number }
  | { action: "fire"; first: number; latest: number; skipped: number; skippedThrough: number | null }

interface ClaimedDispatch {
  run: PulsarRun
  schedule: PulsarSchedule
}

export interface TickReport {
  now: number
  dispatched: number
  skipped: number
  denied: number
  approvalRequired: number
  failed: number
  runs: PulsarRun[]
}

export type CreateResult = { ok: true; schedule: PulsarSchedule } | { ok: false; error: string }
export type ScheduleResult = { ok: true; schedule: PulsarSchedule } | { ok: false; error: string }
export type DeleteResult = { ok: true; id: string } | { ok: false; error: string }
export type RunNowResult = { ok: true; run: PulsarRun } | { ok: false; error: string; run?: PulsarRun }

function ctxEnv(ctx?: PulsarCtx): Env {
  return ctx?.env ?? process.env
}

function clock(ctx?: PulsarCtx): number {
  const now = ctx?.now ?? Date.now()
  if (!Number.isFinite(now)) throw new Error("clock_invalid")
  return now
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(n)))
}

export function globalConcurrency(env: Env, override?: number): number {
  if (override != null && Number.isFinite(override)) return clampInt(override, 1, 32)
  const raw = Number(env.PULSAR_MAX_CONCURRENT)
  if (!Number.isFinite(raw) || raw <= 0) return 4
  return clampInt(raw, 1, 32)
}

function id(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`
}

function blankRun(partial: Pick<PulsarRun, "scheduleId" | "scheduledFor" | "status" | "reason"> & Partial<PulsarRun>, now: number): PulsarRun {
  const terminal = partial.status !== "running"
  return {
    id: partial.id ?? id("run"),
    scheduleId: partial.scheduleId,
    scheduledFor: partial.scheduledFor,
    status: partial.status,
    reason: partial.reason,
    skippedCount: partial.skippedCount ?? null,
    skippedThrough: partial.skippedThrough ?? null,
    startedAt: partial.status === "running" ? now : null,
    finishedAt: terminal ? now : null,
    fabricJobId: null,
    bridge: partial.bridge ?? null,
    action: partial.action ?? null,
    bridgeVerdict: partial.bridgeVerdict ?? null,
    approvalId: partial.approvalId ?? null,
    error: partial.error ?? null,
  }
}

function runningCount(state: PulsarState, scheduleId: string): number {
  return state.runs.reduce((n, run) => n + (run.scheduleId === scheduleId && run.status === "running" ? 1 : 0), 0)
}

function recoverInterrupted(state: PulsarState, now: number): PulsarRun[] {
  const changed: PulsarRun[] = []
  for (const run of state.runs) {
    if (run.status === "running" && !liveDispatch.has(run.id)) {
      run.status = "failed"
      run.reason = "interrupted"
      run.error = "dispatch_did_not_finish"
      run.finishedAt = now
      changed.push(run)
    }
  }
  return changed
}

function dueInterval(anchor: number, step: number, nextRunAt: number, now: number): DuePlan {
  if (nextRunAt > now) return { action: "none" }
  const latestIndex = Math.floor((now - anchor) / step)
  if (latestIndex < 1) return { action: "none" }
  const latest = anchor + latestIndex * step
  const startIndex = Math.ceil((nextRunAt - anchor) / step)
  const first = anchor + startIndex * step
  if (!Number.isFinite(first) || first > latest || first > now) return { action: "none" }
  const count = Math.round((latest - first) / step) + 1
  if (count < 1) return { action: "none" }
  return { action: "fire", first, latest, skipped: count - 1, skippedThrough: count > 1 ? latest - step : null }
}

function dueCron(expr: string, nextRunAt: number, now: number, limit: number): DuePlan {
  if (!Number.isFinite(nextRunAt) || nextRunAt > now) return { action: "none" }
  let cursor = nextRunAt
  if (nextCron(expr, cursor - 1) !== cursor) {
    const n = nextCron(expr, cursor)
    if (n == null || n > now) return { action: "none" }
    cursor = n
  }
  let count = 0
  let first = cursor
  let latest = cursor
  let beforeLatest: number | null = null
  let guard = 0
  while (cursor <= now) {
    beforeLatest = count === 0 ? null : latest
    latest = cursor
    if (count === 0) first = cursor
    count++
    const n = nextCron(expr, cursor)
    if (n == null || n <= cursor) return { action: "drop", first, through: latest, count }
    if (n > now) break
    if (count >= limit) return { action: "drop", first, through: latest, count }
    cursor = n
    if (++guard > limit + 2) return { action: "drop", first, through: latest, count }
  }
  if (count === 0) return { action: "none" }
  return { action: "fire", first, latest, skipped: count - 1, skippedThrough: count > 1 ? beforeLatest : null }
}

function dueFor(schedule: PulsarSchedule, now: number, limit: number): DuePlan {
  if (schedule.nextRunAt == null || schedule.nextRunAt > now) return { action: "none" }
  if (schedule.kind === "once") {
    return { action: "fire", first: schedule.nextRunAt, latest: schedule.nextRunAt, skipped: 0, skippedThrough: null }
  }
  if (schedule.kind === "interval") {
    if (schedule.anchorAt == null || schedule.intervalMs == null) return { action: "none" }
    return dueInterval(schedule.anchorAt, schedule.intervalMs, schedule.nextRunAt, now)
  }
  if (!schedule.cron) return { action: "none" }
  return dueCron(schedule.cron, schedule.nextRunAt, now, limit)
}

function advance(schedule: PulsarSchedule, now: number): void {
  schedule.updatedAt = now
  if (schedule.kind === "once") {
    schedule.enabled = false
    schedule.nextRunAt = null
    schedule.hold = null
    return
  }
  if (schedule.kind === "interval" && schedule.anchorAt != null && schedule.intervalMs != null) {
    const step = schedule.intervalMs
    let next = schedule.anchorAt + (Math.floor((now - schedule.anchorAt) / step) + 1) * step
    if (next <= now) next += step
    schedule.nextRunAt = next
    return
  }
  if (schedule.kind === "cron" && schedule.cron) {
    schedule.nextRunAt = nextCron(schedule.cron, now)
    if (schedule.nextRunAt == null) {
      schedule.enabled = false
      schedule.hold = null
    }
  }
}

function cloneJson(value: unknown, max = 4096): { ok: true; value: unknown } | { ok: false } {
  try {
    const text = JSON.stringify(value)
    if (typeof text !== "string" || text.length > max) return { ok: false }
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

function parseInputs(value: unknown): { ok: true; inputs: ArtifactReference[] } | { ok: false; error: string } {
  if (value == null) return { ok: true, inputs: [] }
  if (!Array.isArray(value) || value.length > 8) return { ok: false, error: "inputs_invalid" }
  const inputs: ArtifactReference[] = []
  for (const item of value) {
    if (!item || typeof item !== "object") return { ok: false, error: "inputs_invalid" }
    const rec = item as { artifactId?: unknown; sha256?: unknown }
    if (typeof rec.artifactId !== "string" || rec.artifactId.length < 1 || rec.artifactId.length > 120) return { ok: false, error: "inputs_invalid" }
    if (rec.sha256 != null && (typeof rec.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(rec.sha256))) return { ok: false, error: "inputs_invalid" }
    inputs.push({ artifactId: rec.artifactId, ...(typeof rec.sha256 === "string" ? { sha256: rec.sha256 } : {}) })
  }
  return { ok: true, inputs }
}

export function createSchedule(input: CreateScheduleInput, ctx: PulsarCtx = {}): CreateResult {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const name = typeof input.name === "string" ? input.name.trim() : ""
  if (!name || name.length > 80 || /[\u0000-\u001f]/.test(name)) return { ok: false, error: "name_required" }
  const kind = input.kind
  if (kind !== "cron" && kind !== "interval" && kind !== "once") return { ok: false, error: "kind_invalid" }
  const work = input.work
  if (!work || typeof work !== "object") return { ok: false, error: "work_required" }
  if ("prompt" in work && work.prompt != null) return { ok: false, error: "prompt_not_accepted" }
  if (typeof work.type !== "string" || !IDENT.test(work.type)) return { ok: false, error: "work_type_invalid" }
  const capability = work.capability == null ? "text" : work.capability
  if (typeof capability !== "string" || !CAPABILITIES.has(capability as ModelCapability)) return { ok: false, error: "capability_invalid" }
  const privacy = work.privacy == null ? "local-only" : work.privacy
  if (privacy !== "local-only" && privacy !== "remote-ok") return { ok: false, error: "privacy_invalid" }
  let modelPreference: string | null = null
  if (typeof work.modelPreference === "string" && work.modelPreference.trim()) {
    modelPreference = work.modelPreference.trim().slice(0, 160)
  } else if (work.modelPreference != null && work.modelPreference !== "") {
    return { ok: false, error: "model_invalid" }
  }
  const inputs = parseInputs(work.inputs)
  if (!inputs.ok) return inputs
  let maxConcurrent = 1
  if (input.maxConcurrent != null) {
    if (typeof input.maxConcurrent !== "number" || !Number.isInteger(input.maxConcurrent) || input.maxConcurrent < 1 || input.maxConcurrent > 32) {
      return { ok: false, error: "max_concurrent_invalid" }
    }
    maxConcurrent = input.maxConcurrent
  }

  let cron: string | null = null
  let intervalMs: number | null = null
  let anchorAt: number | null = null
  let runAt: number | null = null
  let nextRunAt: number | null = null
  if (kind === "cron") {
    if (typeof input.cron !== "string") return { ok: false, error: "cron_invalid" }
    const parsed = parseCron(input.cron)
    if (!parsed.ok) return { ok: false, error: "cron_invalid" }
    cron = input.cron.trim().replace(/\s+/g, " ")
    nextRunAt = nextCron(cron, now)
    if (nextRunAt == null) return { ok: false, error: "cron_never_matches" }
  } else if (kind === "interval") {
    if (typeof input.intervalMs !== "number" || !Number.isInteger(input.intervalMs) || input.intervalMs < 1000 || input.intervalMs > MAX_INTERVAL) {
      return { ok: false, error: "interval_invalid" }
    }
    intervalMs = input.intervalMs
    anchorAt = now
    nextRunAt = now + intervalMs
  } else {
    if (typeof input.runAt !== "number" || !Number.isFinite(input.runAt) || Math.abs(input.runAt) > 8.64e15) return { ok: false, error: "run_at_invalid" }
    runAt = input.runAt
    nextRunAt = input.runAt
  }

  const scheduleId = id("psr")
  let bridge: PulsarSchedule["bridge"] = null
  if (input.bridge != null) {
    const b = input.bridge
    if (!b || typeof b !== "object") return { ok: false, error: "bridge_invalid" }
    if (typeof b.bridge !== "string" || typeof b.action !== "string" || !IDENT.test(b.bridge) || !IDENT.test(b.action)) {
      return { ok: false, error: "bridge_invalid" }
    }
    let args: unknown
    if (b.args === undefined) {
      args = { scheduleId, type: work.type, privacy, capability, model: modelPreference }
    } else {
      const cloned = cloneJson(b.args)
      if (!cloned.ok) return { ok: false, error: "bridge_args_invalid" }
      args = cloned.value
    }
    bridge = { bridge: b.bridge, action: b.action, args, approvalId: null }
  }

  const schedule: PulsarSchedule = {
    id: scheduleId,
    name,
    kind,
    cron,
    intervalMs,
    anchorAt,
    runAt,
    enabled: true,
    work: { type: work.type, capability: capability as ModelCapability, privacy, modelPreference, inputs: inputs.inputs },
    bridge,
    remoteApprovalId: null,
    maxConcurrent,
    createdAt: now,
    updatedAt: now,
    nextRunAt,
    hold: null,
  }
  const state = loadState(env)
  state.schedules.push(schedule)
  saveState(state, env)
  emitPulsarEvent({ kind: "schedule.created", at: now, scheduleId: schedule.id, runId: null, summary: `created ${schedule.name}` }, env)
  return { ok: true, schedule }
}

export function listSchedules(env?: Env): PulsarSchedule[] {
  return loadState(env).schedules
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export function getSchedule(scheduleId: string, env?: Env): PulsarSchedule | null {
  return loadState(env).schedules.find((s) => s.id === scheduleId) ?? null
}

export function listRuns(opts: { env?: Env; scheduleId?: string; limit?: number } = {}): PulsarRun[] {
  let runs = loadState(opts.env).runs
  if (opts.scheduleId) runs = runs.filter((r) => r.scheduleId === opts.scheduleId)
  const limit = Math.max(1, Math.min(opts.limit ?? 100, 1000))
  return runs.slice(-limit)
}

function mutate(scheduleId: string, env: Env, now: number, fn: (schedule: PulsarSchedule) => void): ScheduleResult {
  const state = loadState(env)
  const schedule = state.schedules.find((s) => s.id === scheduleId)
  if (!schedule) return { ok: false, error: "unknown_schedule" }
  fn(schedule)
  schedule.updatedAt = now
  saveState(state, env)
  return { ok: true, schedule }
}

export function pauseSchedule(scheduleId: string, ctx: PulsarCtx = {}): ScheduleResult {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const result = mutate(scheduleId, env, now, (schedule) => { schedule.enabled = false })
  if (result.ok) emitPulsarEvent({ kind: "schedule.paused", at: now, scheduleId, runId: null, summary: `paused ${result.schedule.name}` }, env)
  return result
}

export function resumeSchedule(scheduleId: string, ctx: PulsarCtx = {}): ScheduleResult {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const result = mutate(scheduleId, env, now, (schedule) => { schedule.enabled = true })
  if (result.ok) emitPulsarEvent({ kind: "schedule.resumed", at: now, scheduleId, runId: null, summary: `resumed ${result.schedule.name}` }, env)
  return result
}

export function deleteSchedule(scheduleId: string, ctx: PulsarCtx = {}): DeleteResult {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const state = loadState(env)
  const schedule = state.schedules.find((s) => s.id === scheduleId)
  if (!schedule) return { ok: false, error: "unknown_schedule" }
  state.schedules = state.schedules.filter((s) => s.id !== scheduleId)
  saveState(state, env)
  emitPulsarEvent({ kind: "schedule.deleted", at: now, scheduleId, runId: null, summary: `deleted ${schedule.name}` }, env)
  return { ok: true, id: scheduleId }
}

function note(run: PulsarRun, env: Env): void {
  const kind = run.status === "skipped" ? "run.skipped"
    : run.status === "denied" ? "run.denied"
    : run.status === "approval_required" ? "run.approval_required"
    : run.status === "running" ? "run.started"
    : run.status === "dispatched" ? "run.dispatched"
    : "run.failed"
  emitPulsarEvent({
    kind,
    at: run.finishedAt ?? run.startedAt ?? Date.now(),
    scheduleId: run.scheduleId,
    runId: run.id,
    summary: `${run.reason} ${run.scheduleId}`,
  }, env)
}

function applyGate(schedule: PulsarSchedule, instant: number, now: number, state: PulsarState, env: Env, slots: { n: number }, globalMax: number, queue: ClaimedDispatch[], report: TickReport, opts: { advance: boolean; captureHold: boolean }, precomputed?: ReturnType<typeof gateSchedule>): void {
  if (runningCount(state, schedule.id) >= schedule.maxConcurrent) {
    const run = blankRun({ scheduleId: schedule.id, scheduledFor: instant, status: "skipped", reason: "overlap" }, now)
    state.runs.push(run)
    report.runs.push(run)
    report.skipped++
    if (opts.advance) advance(schedule, now)
    return
  }
  if (slots.n >= globalMax) {
    const run = blankRun({ scheduleId: schedule.id, scheduledFor: instant, status: "skipped", reason: "concurrency_limit" }, now)
    state.runs.push(run)
    report.runs.push(run)
    report.skipped++
    if (opts.advance) advance(schedule, now)
    return
  }
  const gate = precomputed ?? gateSchedule(schedule, env)
  if (gate.verdict === "approval_required") {
    const run = blankRun({
      scheduleId: schedule.id,
      scheduledFor: instant,
      status: "approval_required",
      reason: "bridge_approval_required",
      bridge: gate.bridge,
      action: gate.action,
      bridgeVerdict: "approval_required",
      approvalId: gate.approvalId,
      error: gate.reason,
    }, now)
    state.runs.push(run)
    report.runs.push(run)
    report.approvalRequired++
    if (opts.captureHold) {
      schedule.hold = {
        instant,
        approvalId: gate.approvalId ?? "",
        bridge: gate.bridge ?? "",
        action: gate.action ?? "",
        via: gate.via ?? "bridge",
      }
    }
    schedule.updatedAt = now
    return
  }
  if (gate.verdict === "denied") {
    const run = blankRun({
      scheduleId: schedule.id,
      scheduledFor: instant,
      status: "denied",
      reason: "bridge_denied",
      bridge: gate.bridge,
      action: gate.action,
      bridgeVerdict: "denied",
      error: gate.reason,
    }, now)
    state.runs.push(run)
    report.runs.push(run)
    report.denied++
    schedule.hold = null
    if (opts.advance) advance(schedule, now)
    return
  }
  const run = blankRun({
    scheduleId: schedule.id,
    scheduledFor: instant,
    status: "running",
    reason: "claimed",
    bridge: gate.bridge,
    action: gate.action,
    bridgeVerdict: gate.via ? "permitted" : null,
  }, now)
  state.runs.push(run)
  report.runs.push(run)
  liveDispatch.add(run.id)
  slots.n++
  schedule.hold = null
  if (opts.advance) advance(schedule, now)
  queue.push({ run, schedule })
}

function claim(now: number, env: Env, ctx: PulsarCtx): { report: TickReport; queue: ClaimedDispatch[] } {
  const state = loadState(env)
  const report: TickReport = { now, dispatched: 0, skipped: 0, denied: 0, approvalRequired: 0, failed: 0, runs: [] }
  const interrupted = recoverInterrupted(state, now)
  for (const run of interrupted) {
    report.failed++
    report.runs.push(run)
  }
  const limit = clampInt(ctx.catchupLimit ?? 400_000, 1, 400_000)
  const globalMax = globalConcurrency(env, ctx.maxConcurrent)
  const slots = { n: state.runs.filter((r) => r.status === "running").length }
  const queue: ClaimedDispatch[] = []
  const ordered = state.schedules.slice().sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const schedule of ordered) {
    if (!schedule.enabled) continue
    if (schedule.hold) {
      const instant = schedule.hold.instant
      if (runningCount(state, schedule.id) >= schedule.maxConcurrent || slots.n >= globalMax) continue
      const gate = gateSchedule(schedule, env)
      if (gate.verdict === "approval_required") {
        schedule.hold = {
          instant,
          approvalId: gate.approvalId ?? schedule.hold.approvalId,
          bridge: gate.bridge ?? schedule.hold.bridge,
          action: gate.action ?? schedule.hold.action,
          via: gate.via ?? schedule.hold.via,
        }
        schedule.updatedAt = now
        continue
      }
      schedule.hold = null
      applyGate(schedule, instant, now, state, env, slots, globalMax, queue, report, { advance: true, captureHold: true }, gate)
      continue
    }
    const due = dueFor(schedule, now, limit)
    if (due.action === "none") continue
    if (due.action === "drop") {
      const run = blankRun({
        scheduleId: schedule.id,
        scheduledFor: due.first,
        status: "skipped",
        reason: "catchup_horizon_exceeded",
        skippedCount: due.count,
        skippedThrough: due.through,
      }, now)
      state.runs.push(run)
      report.runs.push(run)
      report.skipped++
      advance(schedule, now)
      continue
    }
    if (due.skipped > 0) {
      const run = blankRun({
        scheduleId: schedule.id,
        scheduledFor: due.first,
        status: "skipped",
        reason: "missed_coalesced",
        skippedCount: due.skipped,
        skippedThrough: due.skippedThrough,
      }, now)
      state.runs.push(run)
      report.runs.push(run)
      report.skipped++
    }
    applyGate(schedule, due.latest, now, state, env, slots, globalMax, queue, report, { advance: true, captureHold: true })
  }
  saveState(state, env)
  for (const run of report.runs) note(run, env)
  return { report, queue }
}

async function finish(item: ClaimedDispatch, result: DispatchResult, now: number, env: Env, report: TickReport): Promise<void> {
  const run = item.run
  if (result.error) {
    run.status = "failed"
    run.reason = "dispatch_error"
    run.error = result.error
    run.fabricJobId = result.fabricJobId
    report.failed++
  } else {
    run.status = "dispatched"
    run.reason = "enqueued"
    run.error = null
    run.fabricJobId = result.fabricJobId
    report.dispatched++
  }
  run.finishedAt = now
  const state = loadState(env)
  const idx = state.runs.findIndex((r) => r.id === run.id)
  if (idx >= 0 && state.runs[idx].status === "running") {
    state.runs[idx] = run
    saveState(state, env)
    note(run, env)
  }
  liveDispatch.delete(run.id)
}

export async function tick(ctx: PulsarCtx = {}): Promise<TickReport> {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const { report, queue } = claim(now, env, ctx)
  const dispatch = ctx.dispatch ?? dispatchFabricJob
  for (const item of queue) {
    let result: DispatchResult
    try {
      result = await dispatch({
        runId: item.run.id,
        schedule: item.schedule,
        scheduledFor: item.run.scheduledFor,
        enqueuedAt: now,
        env,
      })
    } catch (e) {
      result = { fabricJobId: null, error: e instanceof Error ? e.message : String(e) }
    }
    await finish(item, result, now, env, report)
  }
  return report
}

export async function runNow(scheduleId: string, ctx: PulsarCtx = {}): Promise<RunNowResult> {
  const now = clock(ctx)
  const env = ctxEnv(ctx)
  const state = loadState(env)
  const interrupted = recoverInterrupted(state, now)
  const schedule = state.schedules.find((s) => s.id === scheduleId)
  if (!schedule) {
    if (interrupted.length) saveState(state, env)
    return { ok: false, error: "unknown_schedule" }
  }
  if (!schedule.enabled) {
    if (interrupted.length) saveState(state, env)
    return { ok: false, error: "schedule_paused" }
  }
  const report: TickReport = { now, dispatched: 0, skipped: 0, denied: 0, approvalRequired: 0, failed: 0, runs: [] }
  const slots = { n: state.runs.filter((r) => r.status === "running").length }
  const queue: ClaimedDispatch[] = []
  applyGate(schedule, now, now, state, env, slots, globalConcurrency(env, ctx.maxConcurrent), queue, report, { advance: false, captureHold: false })
  saveState(state, env)
  for (const run of interrupted) note(run, env)
  for (const run of report.runs) note(run, env)
  const immediate = queue[0]
  if (!immediate) {
    const run = report.runs[report.runs.length - 1]
    return { ok: false, error: run?.reason ?? "not_started", run }
  }
  const dispatch = ctx.dispatch ?? dispatchFabricJob
  let result: DispatchResult
  try {
    result = await dispatch({ runId: immediate.run.id, schedule, scheduledFor: now, enqueuedAt: now, env })
  } catch (e) {
    result = { fabricJobId: null, error: e instanceof Error ? e.message : String(e) }
  }
  await finish(immediate, result, now, env, report)
  if (immediate.run.status === "dispatched") return { ok: true, run: immediate.run }
  return { ok: false, error: immediate.run.reason, run: immediate.run }
}

let timer: ReturnType<typeof setInterval> | null = null
let activeInterval = 0

export function startPulsarLoop(opts: { intervalMs?: number; tick?: () => Promise<unknown> } = {}): { started: boolean; intervalMs: number } {
  if (timer) return { started: false, intervalMs: activeInterval }
  const raw = opts.intervalMs ?? Number(process.env.PULSAR_TICK_MS)
  activeInterval = clampInt(Number.isFinite(raw) && raw > 0 ? raw : 15_000, 1_000, 3_600_000)
  const run = opts.tick ?? (() => tick())
  timer = setInterval(() => {
    void Promise.resolve(run()).catch(() => {})
  }, activeInterval)
  if (typeof timer === "object" && timer && "unref" in timer) timer.unref()
  return { started: true, intervalMs: activeInterval }
}

export function stopPulsarLoop(): void {
  if (timer) clearInterval(timer)
  timer = null
  activeInterval = 0
}

export function __resetPulsarRuntimeForTests(): void {
  stopPulsarLoop()
  liveDispatch.clear()
}
