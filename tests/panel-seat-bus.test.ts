import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

let dir: string
let bus: typeof import("@/lib/s3v3n-panel/seat-bus")
let teamBus: typeof import("@/lib/signalframe/team-bus")

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "seat-bus-"))
  vi.stubEnv("S3V3N_TEAM_BUS_DIR", path.join(dir, "team"))
  vi.resetModules()
  const store = await import("@/lib/compute-fabric/store")
  store.setFabricDataDirForTests(path.join(dir, "fabric"))
  bus = await import("@/lib/s3v3n-panel/seat-bus")
  teamBus = await import("@/lib/signalframe/team-bus")
})
afterAll(() => {
  vi.unstubAllEnvs()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe("panel seat bus (WhisperMesh)", () => {
  it("logs a task handoff as metadata only and lets the receiver take the body once", () => {
    const body = "retrieved context: heimdall handshake notes"
    const m = bus.publishSeatMessage({ from: "twin-rag", to: "ollama", kind: "task", body })
    expect(m.chars).toBe(body.length)
    expect(m.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(m.bus).toBe("posted")
    const onDisk = fs.readFileSync(bus.seatMessagesPath(), "utf8")
    expect(onDisk).not.toContain("heimdall handshake")
    expect(bus.takeHandoff(m.taskId, "ollama")).toBe(body)
    expect(bus.takeHandoff(m.taskId, "ollama")).toBeNull()
    expect(bus.takeHandoff(m.taskId, "groq")).toBeNull()
  })

  it("posts each message on the whisper channel of the real team bus", () => {
    const m = bus.publishSeatMessage({ from: "ollama", to: "twin-rag", kind: "result", body: "answer text" })
    const whisper = teamBus.listTeamMessages({ channel: "whisper", limit: 10 })
    const hit = whisper.find((w) => w.body.includes(m.id))
    expect(hit?.from).toBe("panel:ollama")
    expect(hit?.body).not.toContain("answer text")
  })

  it("lists a task's thread in order", () => {
    const t = bus.publishSeatMessage({ from: "axios", to: "groq", kind: "task", body: "q" })
    bus.publishSeatMessage({ taskId: t.taskId, from: "groq", to: "axios", kind: "unavailable", body: "", summary: "needs GROQ_API_KEY" })
    const thread = bus.listSeatMessages({ taskId: t.taskId })
    expect(thread.map((x) => x.kind)).toEqual(["task", "unavailable"])
    expect(thread[1].summary).toBe("needs GROQ_API_KEY")
  })
})
