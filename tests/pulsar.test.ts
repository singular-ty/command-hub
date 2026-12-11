/**
 * Pulsar scheduler: cron/interval/once, persistence, missed-run coalesce,
 * in-flight overlap, and the real EchoNexus bridge policy (default deny).
 * Clocks and the dispatch function are injected. Policy, store, and fabric
 * enqueue are the real implementations.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readAudit, resolveApproval } from "@/lib/echonexus/bridge-policy"
import { LAYERS } from "@/lib/echonexus/layers"
import { listFabricJobs } from "@/lib/compute-fabric/jobs"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { listTeamMessages } from "@/lib/signalframe/team-bus"
import {
  __resetPulsarRuntimeForTests,
  createSchedule,
  deleteSchedule,
  listPulsarEvents,
  listRuns,
  listSchedules,
  nextCron,
  parseCron,
  pauseSchedule,
  resumeSchedule,
  runNow,
  startPulsarLoop,
  stopPulsarLoop,
  tick,
  type Dispatcher,
} from "@/lib/pulsar"

const env0 = { ...process.env }
let dir = ""
let echoDir = ""
let fabricDir = ""
let busDir = ""

function env(): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = {
    ...process.env,
    PULSAR_DATA_DIR: dir,
    ECHONEXUS_DATA_DIR: echoDir,
    COMPUTE_FABRIC_DATA_DIR: fabricDir,
    S3V3N_TEAM_BUS_DIR: busDir,
  }
  delete next.ECHONEXUS_CONFIG_DIR
  delete next.PULSAR_AUTOSTART
  return next
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsar-"))
  echoDir = path.join(dir, "echo")
  fabricDir = path.join(dir, "fabric")
  busDir = path.join(dir, "bus")
  fs.mkdirSync(echoDir, { recursive: true })
  process.env = env()
  setFabricDataDirForTests(fabricDir)
  __resetPulsarRuntimeForTests()
})

afterEach(() => {
  vi.useRealTimers()
  __resetPulsarRuntimeForTests()
  setFabricDataDirForTests(null)
  process.env = { ...env0 }
  fs.rmSync(dir, { recursive: true, force: true })
})

const localWork = { type: "pulsar.enqueue", capability: "text" as const, privacy: "local-only" as const }

describe("cron parsing and next run", () => {
  it("parses stars, steps, ranges, and lists", () => {
    expect(parseCron("*/15 * * * *").ok).toBe(true)
    expect(parseCron("1-5/2 0,12 * * 1-5").ok).toBe(true)
    expect(parseCron("0 0 * * 7").ok).toBe(true)
    expect(parseCron("  0   0  * * *  ").ok).toBe(true)
  })

  it("rejects fields that cannot fire", () => {
    for (const expr of ["60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 0 *", "* * * * 8", "*/0 * * * *", "* * * *", "* * * * * *", "0 0 * JAN *", "1,,2 * * * *", "*,1 * * * *"]) {
      expect(parseCron(expr).ok, expr).toBe(false)
    }
  })

  it("computes the next UTC instant strictly after a timestamp", () => {
    const midnight = Date.UTC(2026, 0, 1)
    expect(nextCron("0 0 * * *", midnight)).toBe(Date.UTC(2026, 0, 2))
    expect(nextCron("*/15 * * * *", midnight)).toBe(Date.UTC(2026, 0, 1, 0, 15))
    expect(nextCron("1-5/2 * * * *", midnight)).toBe(Date.UTC(2026, 0, 1, 0, 1))
    expect(nextCron("0,30 1 * * *", midnight)).toBe(Date.UTC(2026, 0, 1, 1, 0))
    expect(nextCron("0,30 1 * * *", Date.UTC(2026, 0, 1, 1, 0))).toBe(Date.UTC(2026, 0, 1, 1, 30))
    expect(nextCron("0,30 1 * * *", Date.UTC(2026, 0, 1, 1, 30))).toBe(Date.UTC(2026, 0, 2, 1, 0))
    // 2026-01-01 is Thursday. Next Monday 00:00 and next Sunday 00:00.
    expect(nextCron("0 0 * * 1", midnight)).toBe(Date.UTC(2026, 0, 5))
    expect(nextCron("0 0 * * 0", midnight)).toBe(Date.UTC(2026, 0, 4))
    expect(nextCron("0 0 * * 7", midnight)).toBe(Date.UTC(2026, 0, 4))
    // Day-of-month OR day-of-week when both are restricted.
    expect(nextCron("0 0 1 * 1", Date.UTC(2025, 11, 31))).toBe(Date.UTC(2026, 0, 1))
    expect(nextCron("0 0 1 * 1", midnight)).toBe(Date.UTC(2026, 0, 5))
    expect(nextCron("0 0 29 2 *", midnight)).toBe(Date.UTC(2028, 1, 29))
    expect(nextCron("0 0 31 2 *", midnight)).toBeNull()
  })
})

describe("persistence", () => {
  it("round-trips a schedule through the local state file", () => {
    const created = createSchedule(
      { name: "Nightly ingest", kind: "cron", cron: "15 4 * * *", work: localWork },
      { now: Date.UTC(2026, 0, 1, 0, 0, 0), env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const file = path.join(dir, "state.json")
    const mode = fs.statSync(file).mode & 0o777
    expect(mode).toBe(0o600)
    const disk = JSON.parse(fs.readFileSync(file, "utf8")) as { version: number; schedules: unknown[] }
    expect(disk.version).toBe(1)
    expect(disk.schedules[0]).toEqual(created.schedule)
    expect(listSchedules(env())[0]).toEqual(created.schedule)
    expect(created.schedule.nextRunAt).toBe(Date.UTC(2026, 0, 1, 4, 15))
  })
})

describe("missed runs", () => {
  it("coalesces missed interval instants into one dispatch and does not repeat them", async () => {
    const created = createSchedule(
      { name: "every ten", kind: "interval", intervalMs: 10_000, work: localWork },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const seen: number[] = []
    const dispatch: Dispatcher = async (input) => {
      seen.push(input.scheduledFor)
      return { fabricJobId: `fab-${input.scheduledFor}`, error: null }
    }
    const first = await tick({ now: 35_000, env: env(), dispatch })
    expect(seen).toEqual([30_000])
    expect(first.dispatched).toBe(1)
    const runs = listRuns({ env: env() })
    const skipped = runs.find((r) => r.reason === "missed_coalesced")
    expect(skipped?.skippedCount).toBe(2)
    expect(skipped?.scheduledFor).toBe(10_000)
    expect(skipped?.skippedThrough).toBe(20_000)
    const fired = runs.find((r) => r.status === "dispatched")
    expect(fired?.scheduledFor).toBe(30_000)
    expect(fired?.fabricJobId).toBe("fab-30000")
    expect(listSchedules(env())[0]?.nextRunAt).toBe(40_000)
    const second = await tick({ now: 35_000, env: env(), dispatch })
    expect(second.dispatched).toBe(0)
    expect(second.skipped).toBe(0)
    expect(seen).toEqual([30_000])
  })

  it("coalesces missed cron hours the same way", async () => {
    const midnight = Date.UTC(2026, 0, 1)
    const created = createSchedule(
      { name: "hourly", kind: "cron", cron: "0 * * * *", work: localWork },
      { now: midnight - 1, env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(created.schedule.nextRunAt).toBe(midnight)
    const seen: number[] = []
    await tick({
      now: midnight + 3.5 * 60 * 60 * 1000,
      env: env(),
      dispatch: async (input) => {
        seen.push(input.scheduledFor)
        return { fabricJobId: "fab-hour", error: null }
      },
    })
    expect(seen).toEqual([midnight + 3 * 60 * 60 * 1000])
    expect(listRuns({ env: env() }).find((r) => r.reason === "missed_coalesced")?.skippedCount).toBe(3)
    expect(listSchedules(env())[0]?.nextRunAt).toBe(midnight + 4 * 60 * 60 * 1000)
  })

  it("fires a missed one-shot once, then stops", async () => {
    const created = createSchedule(
      { name: "once", kind: "once", runAt: 500, work: localWork },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    let calls = 0
    await tick({
      now: 1_000,
      env: env(),
      dispatch: async () => {
        calls += 1
        return { fabricJobId: "fab-once", error: null }
      },
    })
    expect(calls).toBe(1)
    const schedule = listSchedules(env())[0]
    expect(schedule?.enabled).toBe(false)
    expect(schedule?.nextRunAt).toBeNull()
    await tick({ now: 2_000, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "x", error: null } } })
    expect(calls).toBe(1)
    expect(listRuns({ env: env() }).filter((r) => r.status === "dispatched")).toHaveLength(1)
  })

  it("drops a cron backlog past the catch-up cap without dispatching it", async () => {
    const t = Date.UTC(2026, 0, 1)
    createSchedule({ name: "every minute", kind: "cron", cron: "* * * * *", work: localWork }, { now: t - 1, env: env() })
    let calls = 0
    const report = await tick({
      now: t + 10 * 60_000,
      env: env(),
      catchupLimit: 3,
      dispatch: async () => {
        calls += 1
        return { fabricJobId: "nope", error: null }
      },
    })
    expect(calls).toBe(0)
    expect(report.skipped).toBe(1)
    const run = listRuns({ env: env() })[0]
    expect(run?.reason).toBe("catchup_horizon_exceeded")
    expect(run?.skippedCount).toBe(3)
    expect(listSchedules(env())[0]?.nextRunAt).toBe(t + 11 * 60_000)
  })
})

describe("overlap and concurrency", () => {
  it("does not start a second run of the same schedule while a dispatch is in flight", async () => {
    createSchedule({ name: "overlap", kind: "interval", intervalMs: 1_000, work: localWork }, { now: 0, env: env() })
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    let calls = 0
    const dispatch: Dispatcher = async (input) => {
      calls += 1
      await gate
      return { fabricJobId: `fab-${input.scheduledFor}`, error: null }
    }
    const first = tick({ now: 1_000, env: env(), dispatch })
    await vi.waitFor(() => expect(listRuns({ env: env() }).some((r) => r.status === "running")).toBe(true))
    const second = await tick({ now: 2_000, env: env(), dispatch })
    expect(calls).toBe(1)
    expect(second.skipped).toBe(1)
    expect(listRuns({ env: env() }).some((r) => r.reason === "overlap")).toBe(true)
    expect(listSchedules(env())[0]?.nextRunAt).toBe(3_000)
    release()
    await first
    expect(calls).toBe(1)
    expect(listRuns({ env: env() }).some((r) => r.status === "dispatched" && r.scheduledFor === 1_000)).toBe(true)
  })

  it("limits how many schedules dispatch in one tick", async () => {
    const a = createSchedule({ name: "a", kind: "interval", intervalMs: 1_000, work: localWork }, { now: 0, env: env() })
    const b = createSchedule({ name: "b", kind: "interval", intervalMs: 1_000, work: localWork }, { now: 1, env: env() })
    expect(a.ok && b.ok).toBe(true)
    if (!a.ok || !b.ok) return
    const seen: string[] = []
    await tick({
      now: 2_000,
      env: env(),
      maxConcurrent: 1,
      dispatch: async (input) => {
        seen.push(input.schedule.id)
        return { fabricJobId: "fab", error: null }
      },
    })
    expect(seen).toEqual([a.schedule.id])
    expect(listRuns({ env: env() }).some((r) => r.scheduleId === b.schedule.id && r.reason === "concurrency_limit")).toBe(true)
  })

  it("allows a second in-flight run when the schedule limit is 2", async () => {
    createSchedule({ name: "wide", kind: "interval", intervalMs: 1_000, work: localWork, maxConcurrent: 2 }, { now: 0, env: env() })
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    let calls = 0
    const dispatch: Dispatcher = async () => {
      calls += 1
      await gate
      return { fabricJobId: `fab-${calls}`, error: null }
    }
    const first = tick({ now: 1_000, env: env(), dispatch })
    await vi.waitFor(() => expect(calls).toBe(1))
    const second = tick({ now: 2_000, env: env(), dispatch })
    await vi.waitFor(() => expect(calls).toBe(2))
    release()
    await first
    await second
    expect(listRuns({ env: env() }).filter((r) => r.status === "dispatched")).toHaveLength(2)
  })

  it("marks a running row left by a dead process as interrupted and does not rediscover that claim", async () => {
    const created = createSchedule({ name: "restart", kind: "interval", intervalMs: 10_000, work: localWork }, { now: 0, env: env() })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const statePath = path.join(dir, "state.json")
    const state = JSON.parse(fs.readFileSync(statePath, "utf8")) as {
      version: number
      schedules: Array<{ id: string; nextRunAt: number | null }>
      runs: unknown[]
    }
    state.schedules[0].nextRunAt = 40_000
    state.runs.push({
      id: "run_leftover",
      scheduleId: created.schedule.id,
      scheduledFor: 10_000,
      status: "running",
      reason: "claimed",
      skippedCount: null,
      skippedThrough: null,
      startedAt: 10_000,
      finishedAt: null,
      fabricJobId: null,
      bridge: null,
      action: null,
      bridgeVerdict: null,
      approvalId: null,
      error: null,
    })
    fs.writeFileSync(statePath, JSON.stringify(state))
    let calls = 0
    await tick({
      now: 15_000,
      env: env(),
      dispatch: async () => {
        calls += 1
        return { fabricJobId: "x", error: null }
      },
    })
    expect(calls).toBe(0)
    const leftover = listRuns({ env: env() }).find((r) => r.id === "run_leftover")
    expect(leftover?.status).toBe("failed")
    expect(leftover?.reason).toBe("interrupted")
    expect(listSchedules(env())[0]?.nextRunAt).toBe(40_000)
  })
})

describe("bridge policy", () => {
  it("does not enqueue when the bridge policy denies the action", async () => {
    const created = createSchedule(
      {
        name: "denied",
        kind: "once",
        runAt: 1,
        work: localWork,
        bridge: { bridge: "system", action: "arbitrary_execution" },
      },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    let calls = 0
    const report = await tick({
      now: 10,
      env: env(),
      dispatch: async () => {
        calls += 1
        return { fabricJobId: "should-not", error: null }
      },
    })
    expect(calls).toBe(0)
    expect(report.denied).toBe(1)
    const run = listRuns({ env: env() })[0]
    expect(run?.status).toBe("denied")
    expect(run?.reason).toBe("bridge_denied")
    expect(run?.bridgeVerdict).toBe("denied")
    expect(run?.error).toBe("policy:denied")
    expect(listFabricJobs(0, env())).toEqual([])
    const audit = readAudit(20, env())
    expect(audit.some((row) => row.verdict === "denied" && row.bridge === "system" && row.action === "arbitrary_execution" && row.subject === "pulsar")).toBe(true)
    const again = await tick({ now: 20, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "x", error: null } } })
    expect(again.denied).toBe(0)
    expect(calls).toBe(0)
    expect(listRuns({ env: env() })).toHaveLength(1)
  })

  it("holds an approval-required bridge until the operator approves, then enqueues once", async () => {
    const created = createSchedule(
      {
        name: "push",
        kind: "once",
        runAt: 1,
        work: localWork,
        bridge: { bridge: "git", action: "push" },
      },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    let calls = 0
    await tick({ now: 10, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "early", error: null } } })
    expect(calls).toBe(0)
    const held = listSchedules(env())[0]
    expect(held?.hold?.approvalId).toBeTruthy()
    expect(listRuns({ env: env() })[0]?.status).toBe("approval_required")
    const decision = resolveApproval(held!.hold!.approvalId, "approve", env())
    expect(decision.ok).toBe(true)
    await tick({ now: 20, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "after-approval", error: null } } })
    expect(calls).toBe(1)
    expect(listRuns({ env: env() }).some((r) => r.status === "dispatched" && r.fabricJobId === "after-approval")).toBe(true)
    expect(listSchedules(env())[0]?.enabled).toBe(false)
  })

  it("treats remote-ok as a model bridge and does not enqueue without approval", async () => {
    createSchedule(
      {
        name: "remote",
        kind: "once",
        runAt: 1,
        work: { type: "chat", capability: "text", privacy: "remote-ok" },
      },
      { now: 0, env: env() },
    )
    let calls = 0
    await tick({ now: 5, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "remote", error: null } } })
    expect(calls).toBe(0)
    const run = listRuns({ env: env() })[0]
    expect(run?.status).toBe("approval_required")
    expect(run?.bridge).toBe("model")
    expect(run?.action).toBe("call_remote")
    expect(listFabricJobs(0, env())).toEqual([])
  })

  it("enqueues a permitted local action through the fabric job queue", async () => {
    createSchedule(
      {
        name: "status",
        kind: "once",
        runAt: 1,
        work: localWork,
        bridge: { bridge: "system", action: "status" },
      },
      { now: 0, env: env() },
    )
    await tick({ now: 5, env: env() })
    const jobs = listFabricJobs(0, env())
    expect(jobs).toHaveLength(1)
    expect(jobs[0]?.status).toBe("queued")
    expect(jobs[0]?.type).toBe("pulsar.enqueue")
    expect(jobs[0]?.privacy).toBe("local-only")
    const run = listRuns({ env: env() }).find((r) => r.status === "dispatched")
    expect(run?.fabricJobId).toBe(jobs[0]?.id)
    expect(run?.bridgeVerdict).toBe("permitted")
    expect(run?.reason).toBe("enqueued")
  })
})

describe("schedule controls and events", () => {
  it("pauses, resumes, deletes, and posts SignalFrame lifecycle events", async () => {
    const created = createSchedule(
      { name: "controls", kind: "interval", intervalMs: 5_000, work: localWork },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const events = listPulsarEvents(20, env())
    expect(events.some((e) => e.kind === "schedule.created" && e.scheduleId === created.schedule.id)).toBe(true)
    expect(events[0]?.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(events[0]?.lattice_sync).toBe(false)
    expect(events[0]?.busPosted).toBe(true)
    const bus = listTeamMessages({ channel: "system", limit: 10 })
    const posted = bus.find((m) => m.from === "pulsar" && m.body.includes(events[0]!.id))
    expect(posted?.channel).toBe("system")
    const body = JSON.parse(posted!.body) as { type: string; kind: string }
    expect(body.type).toBe("pulsar-event")
    expect(body.kind).toBe("schedule.created")

    expect(pauseSchedule(created.schedule.id, { now: 10, env: env() }).ok).toBe(true)
    let calls = 0
    await tick({ now: 10_000, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "x", error: null } } })
    expect(calls).toBe(0)
    expect(resumeSchedule(created.schedule.id, { now: 11, env: env() }).ok).toBe(true)
    await tick({ now: 10_000, env: env(), dispatch: async () => { calls += 1; return { fabricJobId: "after-resume", error: null } } })
    expect(calls).toBe(1)

    const removed = deleteSchedule(created.schedule.id, { now: 12, env: env() })
    expect(removed.ok).toBe(true)
    expect(listSchedules(env())).toEqual([])
    expect(listRuns({ env: env() }).length).toBeGreaterThan(0)
    expect(listPulsarEvents(20, env()).some((e) => e.kind === "schedule.deleted")).toBe(true)
  })

  it("run-now enqueues without moving the cadence and refuses a paused schedule", async () => {
    const created = createSchedule(
      { name: "manual", kind: "interval", intervalMs: 60_000, work: localWork },
      { now: 0, env: env() },
    )
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const next = created.schedule.nextRunAt
    const ran = await runNow(created.schedule.id, { now: 5, env: env() })
    expect(ran.ok).toBe(true)
    if (!ran.ok) return
    expect(ran.run.status).toBe("dispatched")
    expect(listSchedules(env())[0]?.nextRunAt).toBe(next)
    expect(listFabricJobs(0, env())).toHaveLength(1)
    expect(pauseSchedule(created.schedule.id, { now: 6, env: env() }).ok).toBe(true)
    const paused = await runNow(created.schedule.id, { now: 7, env: env() })
    expect(paused.ok).toBe(false)
    if (paused.ok) return
    expect(paused.error).toBe("schedule_paused")
  })

  it("records a dispatch failure and does not claim the fabric job completed", async () => {
    createSchedule({ name: "fail", kind: "once", runAt: 1, work: localWork }, { now: 0, env: env() })
    await tick({
      now: 5,
      env: env(),
      dispatch: async () => ({ fabricJobId: null, error: "disk_full" }),
    })
    const run = listRuns({ env: env() })[0]
    expect(run?.status).toBe("failed")
    expect(run?.reason).toBe("dispatch_error")
    expect(run?.error).toBe("disk_full")
    expect(listFabricJobs(0, env())).toEqual([])
  })

  it("rejects schedules that cannot fire", () => {
    expect(createSchedule({ name: "", kind: "cron", cron: "0 * * * *", work: localWork }, { now: 0, env: env() }).ok).toBe(false)
    expect(createSchedule({ name: "bad", kind: "cron", cron: "61 * * * *", work: localWork }, { now: 0, env: env() })).toMatchObject({ ok: false, error: "cron_invalid" })
    expect(createSchedule({ name: "never", kind: "cron", cron: "0 0 31 2 *", work: localWork }, { now: 0, env: env() })).toMatchObject({ ok: false, error: "cron_never_matches" })
    expect(createSchedule({ name: "fast", kind: "interval", intervalMs: 500, work: localWork }, { now: 0, env: env() })).toMatchObject({ ok: false, error: "interval_invalid" })
    expect(createSchedule({ name: "prompt", kind: "once", runAt: 1, work: { ...localWork, prompt: "secret" } }, { now: 0, env: env() })).toMatchObject({ ok: false, error: "prompt_not_accepted" })
  })
})

describe("loop", () => {
  it("ticks on the interval and stops when asked", async () => {
    vi.useFakeTimers()
    let calls = 0
    const started = startPulsarLoop({ intervalMs: 1_000, tick: async () => { calls += 1 } })
    expect(started.started).toBe(true)
    expect(startPulsarLoop({ intervalMs: 1_000, tick: async () => { calls += 1 } }).started).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(calls).toBe(2)
    stopPulsarLoop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(calls).toBe(2)
    vi.useRealTimers()
  })
})

describe("EchoNexus listing", () => {
  it("lists Pulsar as RUNNABLE only on the layer map the tests exercise", () => {
    const layer = LAYERS.find((l) => l.id === "echonexus")
    const part = layer?.parts.find((p) => p.paths.includes("lib/pulsar"))
    expect(part?.status).toBe("RUNNABLE")
    const doc = fs.readFileSync(path.join(process.cwd(), "docs", "PULSAR.md"), "utf8")
    expect(doc).toMatch(/Status:\s*RUNNABLE/)
    expect(doc).toContain("missed_coalesced")
    expect(doc).toContain("submitFabricJob")
    expect(doc).toContain("checkBridge")
  })
})
