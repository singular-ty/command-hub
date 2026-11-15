/**
 * EchoPulse + Kepler Engine API routes: fail-closed auth, real public-sample upload,
 * Tumbleweed dataset load, AXIOS hand-off job creation.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const env = { ...process.env }
const TOKEN = "hub-test-token-echopulse"
let root: string
const fixture = (f: string) => fs.readFileSync(path.join(__dirname, "fixtures", "echopulse", f))

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ep-routes-"))
  process.env.HUB_API_TOKEN = TOKEN
  delete process.env.HUB_OPEN_LAB
  process.env.ECHOPULSE_DATA_DIR = path.join(root, "echopulse")
  process.env.KEPLER_ENGINE_DATA_DIR = path.join(root, "kepler")
  process.env.COMPUTE_FABRIC_DATA_DIR = path.join(root, "fabric")
  process.env.S3V3N_TEAM_BUS_DIR = path.join(root, "bus")
  vi.resetModules()
})
afterEach(() => {
  process.env = { ...env }
  fs.rmSync(root, { recursive: true, force: true })
})
const auth = { authorization: `Bearer ${TOKEN}` }

describe("echopulse route", () => {
  it("fails closed without a hub token", async () => {
    const { GET, POST } = await import("@/app/api/echopulse/route")
    expect((await GET(new Request("http://hub.local/api/echopulse"))).status).toBe(401)
    expect((await POST(new Request("http://hub.local/api/echopulse", { method: "POST" }))).status).toBe(401)
  })
  it("analyzes an uploaded public WAV, stores the artifact and lists the event", async () => {
    const { GET, POST } = await import("@/app/api/echopulse/route")
    const fd = new FormData()
    fd.append("file", new File([fixture("dtmf9.wav")], "dtmf9.wav", { type: "audio/wav" }))
    fd.append("source", "https://commons.wikimedia.org/wiki/File:Dtmf9.wav")
    const r = await POST(new Request("http://hub.local/api/echopulse", { method: "POST", body: fd, headers: auth }))
    expect(r.status).toBe(200)
    const j = await r.json()
    expect(j.ok).toBe(true)
    expect(j.artifact.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(j.result.events[0].classification.label).toBe("dtmf:9")
    expect(j.result.events[0].provenance.artifactId).toBe(j.artifact.id)
    const list = await (await GET(new Request("http://hub.local/api/echopulse?action=events", { headers: auth }))).json()
    expect(list.count).toBeGreaterThanOrEqual(1)
    const bus = fs.readdirSync(path.join(root, "bus"), { recursive: true }).map(String)
    expect(bus.length).toBeGreaterThan(0)
  })
  it("rejects a request without a file", async () => {
    const { POST } = await import("@/app/api/echopulse/route")
    const r = await POST(new Request("http://hub.local/api/echopulse", { method: "POST", body: new FormData(), headers: auth }))
    expect(r.status).toBe(400)
  })
})

describe("kepler-engine route", () => {
  it("fails closed without a hub token", async () => {
    const { GET, POST } = await import("@/app/api/kepler-engine/route")
    expect((await GET(new Request("http://hub.local/api/kepler-engine"))).status).toBe(401)
    expect((await POST(new Request("http://hub.local/api/kepler-engine", { method: "POST" }))).status).toBe(401)
  })
  it("builds, saves and hands off a graph; unknown job → 404", async () => {
    const { GET, POST } = await import("@/app/api/kepler-engine/route")
    const fd = new FormData()
    fd.append("files", new File([fs.readFileSync(path.join(__dirname, "fixtures", "kepler", "test-fixture-entities.csv"))], "test-fixture-entities.csv", { type: "text/csv" }))
    fd.append("operation", "TEST")
    const built = await (await POST(new Request("http://hub.local/api/kepler-engine", { method: "POST", body: fd, headers: auth }))).json()
    expect(built.ok).toBe(true)
    expect(built.graph.entities.length).toBeGreaterThan(0)
    expect(built.kepler.length).toBeGreaterThanOrEqual(1)
    const list = await (await GET(new Request("http://hub.local/api/kepler-engine?action=graphs", { headers: auth }))).json()
    expect(list.graphs.map((g: { graphId: string }) => g.graphId)).toContain(built.graph.graphId)
    const h = await (
      await POST(new Request("http://hub.local/api/kepler-engine", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ action: "handoff", graphId: built.graph.graphId, target: "AXIOS" }) }))
    ).json()
    expect(h.ok).toBe(true)
    expect(h.job.type).toBe("kepler.entity-analysis.axios")
    const bad = await POST(new Request("http://hub.local/api/kepler-engine", { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ action: "run_job", jobId: "nope" }) }))
    expect(bad.status).toBe(404)
  })
  it("loads the committed Operation Tumbleweed dataset as DOCUMENTED entities (never OBSERVED)", async () => {
    const { GET } = await import("@/app/api/kepler-engine/route")
    const j = await (await GET(new Request("http://hub.local/api/kepler-engine?action=tumbleweed", { headers: auth }))).json()
    expect(j.ok).toBe(true)
    expect(j.graph.entities.length).toBeGreaterThan(500)
    expect(j.graph.entities.some((e: { evidenceClass: string }) => e.evidenceClass === "OBSERVED")).toBe(false)
    const placed = j.graph.entities.filter((e: { geo: unknown }) => e.geo)
    expect(placed.length).toBeGreaterThan(0)
    const rels = j.graph.relationships as Array<{ type: string; evidenceClass: string; candidate: boolean }>
    const stated = rels.filter((r) => r.type === "mentions")
    const coMention = rels.filter((r) => r.type === "co-mentioned")
    expect(stated.length).toBeGreaterThan(0)
    expect(stated.every((r) => r.evidenceClass === "DOCUMENTED" && !r.candidate)).toBe(true)
    expect(coMention.length).toBeGreaterThan(0)
    expect(coMention.every((r) => r.evidenceClass === "CORRELATED" && r.candidate)).toBe(true)
  }, 60_000)
})
