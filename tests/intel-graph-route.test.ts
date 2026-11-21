/** /api/intel-graph + TRX route tests. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { NextRequest } from "next/server"
import * as graphRoute from "@/app/api/intel-graph/route"
import * as tRoute from "@/app/api/intel-graph/transforms/route"
import * as trxRoute from "@/app/api/intel-graph/trx/[transform]/route"
import { setIntelGraphDirForTests } from "@/lib/intel-graph/store"

const TOKEN = "intel-graph-test-token-71c2"
let dir = ""
const saved: Record<string, string | undefined> = {}

function req(url: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`
  return new NextRequest(new URL(url, "http://localhost:3000"), { method: init.method || "GET", headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined })
}
const trxBody = (value: string, type = "maltego.EmailAddress", token?: string) =>
  `<MaltegoMessage><MaltegoTransformRequestMessage><Entities><Entity Type="${type}"><Value>${value}</Value></Entity></Entities>${token ? `<TransformFields><Field Name="hub.token">${token}</Field></TransformFields>` : ""}</MaltegoTransformRequestMessage></MaltegoMessage>`
const params = (transform: string) => ({ params: Promise.resolve({ transform }) })

beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "HUB_OPEN_LAB", "SECURE_MODE", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY"]) saved[k] = process.env[k]
  process.env.HUB_API_TOKEN = TOKEN
  delete process.env.HUB_OPEN_LAB
  delete process.env.SECURE_MODE
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "intel-graph-"))
  setIntelGraphDirForTests(dir)
})
afterEach(() => {
  setIntelGraphDirForTests(null)
  fs.rmSync(dir, { recursive: true, force: true })
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

describe("auth (fail closed)", () => {
  it("rejects missing/wrong tokens and open-lab", async () => {
    expect((await graphRoute.GET(req("/api/intel-graph", { token: null }))).status).toBe(401)
    expect((await graphRoute.GET(req("/api/intel-graph", { token: "bad" }))).status).toBe(401)
    expect((await tRoute.GET(req("/api/intel-graph/transforms", { token: null }))).status).toBe(401)
    delete process.env.HUB_API_TOKEN
    process.env.HUB_OPEN_LAB = "1"
    expect((await graphRoute.GET(req("/api/intel-graph", { token: null }))).status).toBe(403)
  })
})

describe("graph lifecycle", () => {
  it("starts empty, imports Tumbleweed + seed, cross-links, moves lanes, transforms, clears", async () => {
    const empty = await (await graphRoute.GET(req("/api/intel-graph"))).json()
    expect(empty.stats.nodes).toBe(0)
    const tw = await (await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "import-tumbleweed", minMentions: 50 } }))).json()
    expect(tw.ok).toBe(true)
    expect(tw.addedNodes).toBeGreaterThan(10)
    const seed = await (await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "import-osint", selector: "ops@acme.io" } }))).json()
    expect(seed.ok).toBe(true)
    const g = await (await graphRoute.GET(req("/api/intel-graph"))).json()
    expect(g.graph.edges.some((e: { source: string; target: string }) => e.source === "email:ops@acme.io" && e.target === "domain:acme.io")).toBe(true)
    expect(g.stats.bySource.tumbleweed).toBeGreaterThan(10)
    const lane = await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "set-lane", id: "email:ops@acme.io", lane: "investigating" } }))
    expect(lane.status).toBe(200)
    const bad = await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "set-lane", id: "email:ops@acme.io", lane: "nope" } }))
    expect(bad.status).toBe(400)
    const tr = await (await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "transform", id: "email:ops@acme.io", transform: "sd.EmailToDomain" } }))).json()
    expect(tr.ok).toBe(true)
    const noConfirm = await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "clear" } }))
    expect(noConfirm.status).toBe(400)
    const cl = await (await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "clear", confirm: "clear" } }))).json()
    expect(cl.stats.nodes).toBe(0)
  })
  it("lists transforms and runs one standalone", async () => {
    const l = await (await tRoute.GET(req("/api/intel-graph/transforms"))).json()
    expect(l.transforms.map((t: { id: string }) => t.id)).toContain("sd.DomainToSubdomainsCT")
    const r = await (await tRoute.POST(req("/api/intel-graph/transforms", { method: "POST", body: { transform: "sd.EmailToDomain", type: "email", value: "a@b.io" } }))).json()
    expect(r.entities[0].value).toBe("b.io")
  })
})

describe("Maltego TRX endpoint", () => {
  it("401 without token; accepts the hub.token transform setting; 404 unknown transform", async () => {
    const noTok = await trxRoute.POST(new Request("http://localhost/api/intel-graph/trx/sd.EmailToDomain", { method: "POST", body: trxBody("a@acme.io") }), params("sd.EmailToDomain"))
    expect(noTok.status).toBe(401)
    expect(await noTok.text()).toContain("MaltegoTransformExceptionMessage")
    const wrong = await trxRoute.POST(new Request("http://localhost/x", { method: "POST", body: trxBody("a@acme.io", undefined, "wrong") }), params("sd.EmailToDomain"))
    expect(wrong.status).toBe(401)
    const ok = await trxRoute.POST(new Request("http://localhost/x", { method: "POST", body: trxBody("a@acme.io", undefined, TOKEN) }), params("sd.EmailToDomain"))
    expect(ok.status).toBe(200)
    const x = await ok.text()
    expect(x).toContain('<Entity Type="maltego.Domain"><Value>acme.io</Value>')
    const hdr = await trxRoute.POST(new Request("http://localhost/x", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: trxBody("https://w.acme.io/a", "maltego.URL") }), params("sd.UrlToDomain"))
    expect(await hdr.text()).toContain("<Value>w.acme.io</Value>")
    const unk = await trxRoute.POST(new Request("http://localhost/x", { method: "POST", body: trxBody("a@acme.io", undefined, TOKEN) }), params("sd.Nope"))
    expect(unk.status).toBe(404)
  })
})
