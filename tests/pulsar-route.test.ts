/**
 * /api/pulsar auth and schedule actions. The handler calls the real scheduler.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { __resetPulsarRuntimeForTests } from "@/lib/pulsar"
import { listFabricJobs } from "@/lib/compute-fabric/jobs"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { GET, POST } from "@/app/api/pulsar/route"

const TOKEN = "pulsar-route-test-token-0123456789"
const env0 = { ...process.env }
let dir = ""

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "pulsar-route-"))
  process.env = {
    ...env0,
    PULSAR_DATA_DIR: path.join(dir, "pulsar"),
    ECHONEXUS_DATA_DIR: path.join(dir, "echo"),
    COMPUTE_FABRIC_DATA_DIR: path.join(dir, "fabric"),
    S3V3N_TEAM_BUS_DIR: path.join(dir, "bus"),
  }
  delete process.env.ECHONEXUS_CONFIG_DIR
  delete process.env.PULSAR_AUTOSTART
  delete process.env.HUB_API_TOKEN
  delete process.env.OPERATOR_API_TOKEN
  delete process.env.HEIMDALL_API_KEY
  delete process.env.SECURE_MODE
  delete process.env.HUB_OPEN_LAB
  setFabricDataDirForTests(path.join(dir, "fabric"))
  __resetPulsarRuntimeForTests()
})

afterEach(() => {
  __resetPulsarRuntimeForTests()
  setFabricDataDirForTests(null)
  process.env = { ...env0 }
  fs.rmSync(dir, { recursive: true, force: true })
})

function get(token?: string, id?: string) {
  const url = id ? `http://hub.local/api/pulsar?id=${id}` : "http://hub.local/api/pulsar"
  return new NextRequest(url, { headers: token ? { authorization: `Bearer ${token}` } : {} })
}

function post(body: unknown, token?: string) {
  return new NextRequest("http://hub.local/api/pulsar", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
}

describe("/api/pulsar", () => {
  it("refuses callers without the hub token", async () => {
    expect((await GET(get())).status).toBe(403)
    expect((await POST(post({ action: "tick" }))).status).toBe(403)
    process.env.HUB_OPEN_LAB = "1"
    expect((await POST(post({ action: "create", name: "x", kind: "once", runAt: 1, work: { type: "pulsar.enqueue" } }))).status).toBe(403)
    process.env.HUB_API_TOKEN = TOKEN
    expect((await GET(get())).status).toBe(401)
    expect((await GET(get("wrong-token"))).status).toBe(401)
    expect((await POST(post({ action: "tick" }, "wrong-token"))).status).toBe(401)
  })

  it("creates, lists, pauses, resumes, runs now, ticks, and deletes", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const created = await POST(post({
      action: "create",
      name: "hourly",
      kind: "cron",
      cron: "0 * * * *",
      work: { type: "pulsar.enqueue", capability: "text", privacy: "local-only" },
    }, TOKEN))
    expect(created.status).toBe(200)
    const schedule = (await created.json()).schedule as { id: string; nextRunAt: number }
    expect(schedule.id).toMatch(/^psr_/)
    const listed = await GET(get(TOKEN))
    expect(listed.status).toBe(200)
    expect((await listed.json()).schedules.map((s: { id: string }) => s.id)).toContain(schedule.id)
    const one = await GET(get(TOKEN, schedule.id))
    expect((await one.json()).schedule.id).toBe(schedule.id)

    const paused = await POST(post({ action: "pause", id: schedule.id }, TOKEN))
    expect((await paused.json()).schedule.enabled).toBe(false)
    const resumed = await POST(post({ action: "resume", id: schedule.id }, TOKEN))
    expect((await resumed.json()).schedule.enabled).toBe(true)

    const manual = await POST(post({
      action: "create",
      name: "manual",
      kind: "interval",
      intervalMs: 60_000,
      work: { type: "pulsar.enqueue" },
    }, TOKEN))
    const manualId = (await manual.json()).schedule.id as string
    const ran = await POST(post({ action: "run-now", id: manualId }, TOKEN))
    expect(ran.status).toBe(200)
    const ranBody = await ran.json()
    expect(ranBody.ok).toBe(true)
    expect(ranBody.run.status).toBe("dispatched")
    expect(listFabricJobs(0, process.env).map((j) => j.id)).toContain(ranBody.run.fabricJobId)

    const once = await POST(post({
      action: "create",
      name: "past",
      kind: "once",
      runAt: 1,
      work: { type: "pulsar.enqueue" },
    }, TOKEN))
    const onceId = (await once.json()).schedule.id as string
    const ticked = await POST(post({ action: "tick" }, TOKEN))
    expect(ticked.status).toBe(200)
    const report = (await ticked.json()).report as { dispatched: number }
    expect(report.dispatched).toBeGreaterThanOrEqual(1)
    expect(listFabricJobs(0, process.env).some((j) => j.type === "pulsar.enqueue")).toBe(true)

    const removed = await POST(post({ action: "delete", id: onceId }, TOKEN))
    expect(removed.status).toBe(200)
    expect((await GET(get(TOKEN, onceId))).status).toBe(404)
    expect((await POST(post({ action: "pause", id: "missing" }, TOKEN))).status).toBe(404)
    expect((await POST(post({ action: "create", name: "bad", kind: "cron", cron: "nope", work: { type: "pulsar.enqueue" } }, TOKEN))).status).toBe(400)
  })

  it("returns 403 when bridge policy denies run-now and does not enqueue", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const created = await POST(post({
      action: "create",
      name: "denied",
      kind: "once",
      runAt: 1,
      work: { type: "pulsar.enqueue", privacy: "local-only" },
      bridge: { bridge: "system", action: "arbitrary_execution" },
    }, TOKEN))
    const id = (await created.json()).schedule.id as string
    const ran = await POST(post({ action: "run-now", id }, TOKEN))
    expect(ran.status).toBe(403)
    const body = await ran.json()
    expect(body.ok).toBe(false)
    expect(body.run.status).toBe("denied")
    expect(body.run.reason).toBe("bridge_denied")
    expect(listFabricJobs(0, process.env)).toEqual([])
  })
})
