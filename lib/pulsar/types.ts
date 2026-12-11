/**
 * Pulsar schedule and run records.
 * A dispatched run means a compute-fabric job was queued. It does not mean the job finished.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import type { ArtifactReference, ModelCapability, PrivacyPolicy } from "@/lib/compute-fabric/types"

export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type ScheduleKind = "cron" | "interval" | "once"

export type RunStatus = "running" | "dispatched" | "skipped" | "denied" | "approval_required" | "failed"

export type PulsarEventKind =
  | "schedule.created"
  | "schedule.paused"
  | "schedule.resumed"
  | "schedule.deleted"
  | "run.started"
  | "run.skipped"
  | "run.denied"
  | "run.approval_required"
  | "run.dispatched"
  | "run.failed"

export interface PulsarWork {
  type: string
  capability: ModelCapability
  privacy: PrivacyPolicy
  modelPreference: string | null
  inputs: ArtifactReference[]
}

export interface PulsarBridge {
  bridge: string
  action: string
  /** Bound into the bridge approval hash. Not copied onto SignalFrame events. */
  args: unknown
  approvalId: string | null
}

export interface PulsarHold {
  instant: number
  approvalId: string
  bridge: string
  action: string
  via: "bridge" | "remote"
}

export interface PulsarSchedule {
  id: string
  name: string
  kind: ScheduleKind
  cron: string | null
  intervalMs: number | null
  anchorAt: number | null
  runAt: number | null
  enabled: boolean
  work: PulsarWork
  bridge: PulsarBridge | null
  remoteApprovalId: string | null
  maxConcurrent: number
  createdAt: number
  updatedAt: number
  nextRunAt: number | null
  hold: PulsarHold | null
}

export interface PulsarRun {
  id: string
  scheduleId: string
  scheduledFor: number
  status: RunStatus
  reason: string
  skippedCount: number | null
  skippedThrough: number | null
  startedAt: number | null
  finishedAt: number | null
  fabricJobId: string | null
  bridge: string | null
  action: string | null
  bridgeVerdict: "permitted" | "denied" | "approval_required" | null
  approvalId: string | null
  error: string | null
}

export interface PulsarEvent {
  id: string
  kind: PulsarEventKind
  at: number
  scheduleId: string | null
  runId: string | null
  summary: string
  hold: typeof HOLD
  lattice_sync: false
  /** True when the SignalFrame system bus accepted the post. The jsonl row remains either way. */
  busPosted: boolean
}

export interface PulsarState {
  version: 1
  schedules: PulsarSchedule[]
  runs: PulsarRun[]
}

export type Env = Record<string, string | undefined>

export interface DispatchInput {
  runId: string
  schedule: PulsarSchedule
  scheduledFor: number
  enqueuedAt: number
  env: Env
}

export interface DispatchResult {
  fabricJobId: string | null
  error: string | null
}

export type Dispatcher = (input: DispatchInput) => Promise<DispatchResult>

export interface PulsarCtx {
  now?: number
  env?: Env
  dispatch?: Dispatcher
  maxConcurrent?: number
  /** Max cron instants walked while catching up. Past this, the backlog is dropped. */
  catchupLimit?: number
}

export interface CreateWorkInput {
  type?: unknown
  capability?: unknown
  privacy?: unknown
  modelPreference?: unknown
  inputs?: unknown
  prompt?: unknown
}

export interface CreateScheduleInput {
  name?: unknown
  kind?: unknown
  cron?: unknown
  intervalMs?: unknown
  runAt?: unknown
  work?: CreateWorkInput | null
  bridge?: { bridge?: unknown; action?: unknown; args?: unknown } | null
  maxConcurrent?: unknown
}
