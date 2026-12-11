export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * /api/pulsar — list, create, pause, resume, delete, run-now, tick.
 * Hub token required. Bridge-crossing schedules use checkBridge before enqueue.
 * A dispatched run is a queued compute-fabric job, not a finished model call.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */
import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import {
  createSchedule,
  deleteSchedule,
  getSchedule,
  listPulsarEvents,
  listRuns,
  listSchedules,
  pauseSchedule,
  resumeSchedule,
  runNow,
  startPulsarLoop,
  tick,
  type PulsarRun,
  type RunNowResult,
} from "@/lib/pulsar"

const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

let autostarted = false
function maybeAutostart(): void {
  if (process.env.PULSAR_AUTOSTART !== "1" || autostarted) return
  autostarted = true
  startPulsarLoop()
}

function runResponse(result: RunNowResult): NextResponse {
  if (!result.ok && result.error === "unknown_schedule") {
    return NextResponse.json({ ok: false, ...H, error: result.error }, { status: 404 })
  }
  if (!result.ok && result.error === "schedule_paused") {
    return NextResponse.json({ ok: false, ...H, error: result.error }, { status: 409 })
  }
  const run: PulsarRun | undefined = result.run
  if (!run) return NextResponse.json({ ok: false, ...H, error: result.ok ? "not_started" : result.error }, { status: 400 })
  if (run.status === "dispatched") return NextResponse.json({ ok: true, ...H, run })
  const status = run.status === "approval_required" ? 202 : run.status === "denied" ? 403 : run.status === "failed" ? 502 : 409
  return NextResponse.json({ ok: false, ...H, error: result.ok ? run.reason : result.error, run }, { status })
}

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "pulsar:GET", requireInSecureMode: true })
  if (denied) return denied
  maybeAutostart()
  const url = new URL(req.url)
  const id = url.searchParams.get("id")
  if (id) {
    const schedule = getSchedule(id)
    if (!schedule) return NextResponse.json({ ok: false, ...H, error: "unknown_schedule" }, { status: 404 })
    return NextResponse.json({ ok: true, ...H, schedule, runs: listRuns({ scheduleId: id, limit: 50 }) })
  }
  return NextResponse.json({
    ok: true,
    ...H,
    schedules: listSchedules(),
    runs: listRuns({ limit: 50 }),
    events: listPulsarEvents(50),
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "pulsar:POST", requireInSecureMode: true })
  if (denied) return denied
  maybeAutostart()
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, ...H, error: "invalid_json" }, { status: 400 })
  const action = typeof body.action === "string" ? body.action : ""
  const id = typeof body.id === "string" ? body.id : ""
  try {
    if (action === "create") {
      const created = createSchedule({
        name: body.name,
        kind: body.kind,
        cron: body.cron,
        intervalMs: body.intervalMs,
        runAt: body.runAt,
        work: body.work as CreateWork,
        bridge: body.bridge as CreateBridge,
        maxConcurrent: body.maxConcurrent,
      })
      if (!created.ok) return NextResponse.json({ ok: false, ...H, error: created.error }, { status: 400 })
      return NextResponse.json({ ok: true, ...H, schedule: created.schedule })
    }
    if (action === "pause" || action === "resume" || action === "delete" || action === "run-now") {
      if (!id) return NextResponse.json({ ok: false, ...H, error: "id_required" }, { status: 400 })
    }
    if (action === "pause") {
      const result = pauseSchedule(id)
      if (!result.ok) return NextResponse.json({ ok: false, ...H, error: result.error }, { status: 404 })
      return NextResponse.json({ ok: true, ...H, schedule: result.schedule })
    }
    if (action === "resume") {
      const result = resumeSchedule(id)
      if (!result.ok) return NextResponse.json({ ok: false, ...H, error: result.error }, { status: 404 })
      return NextResponse.json({ ok: true, ...H, schedule: result.schedule })
    }
    if (action === "delete") {
      const result = deleteSchedule(id)
      if (!result.ok) return NextResponse.json({ ok: false, ...H, error: result.error }, { status: 404 })
      return NextResponse.json({ ok: true, ...H, id: result.id })
    }
    if (action === "run-now") return runResponse(await runNow(id))
    if (action === "tick") {
      const report = await tick()
      return NextResponse.json({ ok: true, ...H, report })
    }
    return NextResponse.json({ ok: false, ...H, error: "unknown_action" }, { status: 400 })
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ ok: false, ...H, error: message.slice(0, 200) }, { status: 500 })
  }
}

type CreateWork = { type?: unknown; capability?: unknown; privacy?: unknown; modelPreference?: unknown; inputs?: unknown; prompt?: unknown } | null
type CreateBridge = { bridge?: unknown; action?: unknown; args?: unknown } | null
