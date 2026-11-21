/** /api/intel-graph/connectors + fanout action + needs-key over HTTP routes. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { NextRequest } from "next/server"
import * as graphRoute from "@/app/api/intel-graph/route"
import * as tRoute from "@/app/api/intel-graph/transforms/route"
import * as cRoute from "@/app/api/intel-graph/connectors/route"
import * as trxRoute from "@/app/api/intel-graph/trx/[transform]/route"
import { setIntelGraphDirForTests } from "@/lib/intel-graph/store"

const TOKEN = "mesh-route-test-token-5d1e"
const ENV = ["HUB_API_TOKEN", "HUB_OPEN_LAB", "SECURE_MODE", "SHODAN_API_KEY", "HIBP_API_KEY", "DEHASHED_API_KEY", "LEAKLOOKUP_API_KEY", "INTELX_API_KEY"]
const saved: Record<string, string | undefined> = {}
let dir = ""
function req(url: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`
  return new NextRequest(new URL(url, "http://localhost:3000"), { method: init.method || "GET", headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined })
}
beforeEach(() => {
  for (const k of ENV) {
    saved[k] = process.env[k]
    delete process.env[k]
  }
  process.env.HUB_API_TOKEN = TOKEN
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mesh-route-"))
  setIntelGraphDirForTests(dir)
})
afterEach(() => {
  setIntelGraphDirForTests(null)
  fs.rmSync(dir, { recursive: true, force: true })
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

describe("/api/intel-graph/connectors", () => {
  it("fails closed, lists honest states, never leaks keys, probe needs key", async () => {
    expect((await cRoute.GET(req("/api/intel-graph/connectors", { token: null }))).status).toBe(401)
    process.env.LEAKLOOKUP_API_KEY = "ll-secret-should-not-appear"
    const res = await cRoute.GET(req("/api/intel-graph/connectors"))
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(text).not.toContain("ll-secret-should-not-appear")
    const d = JSON.parse(text)
    const st = Object.fromEntries(d.connectors.map((c: { id: string; state: string }) => [c.id, c.state]))
    expect(st).toMatchObject({ shodan: "needs-key", hibp: "needs-key", dehashed: "needs-key", intelx: "needs-key", leaklookup: "ready", "shodan-internetdb": "ready" })
    expect(["ready", "web-fallback", "not-installed"]).toContain(st.exploitdb)
    const p = await (await cRoute.POST(req("/api/intel-graph/connectors", { method: "POST", body: { probe: "shodan" } }))).json()
    expect(p.probe).toEqual({ ok: false, detail: "needs key: SHODAN_API_KEY" })
    expect((await cRoute.POST(req("/api/intel-graph/connectors", { method: "POST", body: { probe: "nope" } }))).status).toBe(404)
  })
})

describe("needs-key over every entry point", () => {
  it("standalone transform → 503 needs_key; graph transform → 503; TRX → exception XML", async () => {
    const s = await tRoute.POST(req("/api/intel-graph/transforms", { method: "POST", body: { transform: "sd.IPToShodanHost", type: "ip", value: "8.8.8.8" } }))
    expect(s.status).toBe(503)
    expect((await s.json()).error).toBe("needs_key")
    await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "add-node", type: "email", value: "ops@example.com" } }))
    const g = await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "transform", id: "email:ops@example.com", transform: "sd.DeHashedSearch" } }))
    expect(g.status).toBe(503)
    const xml = `<MaltegoMessage><MaltegoTransformRequestMessage><Entities><Entity Type="maltego.EmailAddress"><Value>ops@example.com</Value></Entity></Entities></MaltegoTransformRequestMessage></MaltegoMessage>`
    const trx = await trxRoute.POST(new NextRequest(new URL("http://localhost/api/intel-graph/trx/sd.EmailToBreachesHIBP"), { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: xml }), { params: Promise.resolve({ transform: "sd.EmailToBreachesHIBP" }) })
    const body = await trx.text()
    expect(body).toContain("MaltegoTransformExceptionMessage")
    expect(body).toContain("HIBP_API_KEY")
  })
})

describe("fanout action", () => {
  it("selector query seeds + fans out (offline subset) and reports needs-key rows", async () => {
    const r = await (
      await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "fanout", selector: "ops@example.com", includeNetwork: false, depth: 1, transforms: ["sd.EmailToDomain", "sd.EmailToBreachesHIBP", "sd.DeHashedSearch", "sd.IntelXSearch"] } }))
    ).json()
    expect(r.ok).toBe(true)
    expect(r.id).toBe("email:ops@example.com")
    const st = Object.fromEntries(r.results.map((x: { transform: string; status: string }) => [x.transform, x.status]))
    expect(st).toEqual({ "sd.EmailToDomain": "ok", "sd.EmailToBreachesHIBP": "needs_key", "sd.DeHashedSearch": "needs_key", "sd.IntelXSearch": "needs_key" })
    const g = await (await graphRoute.GET(req("/api/intel-graph"))).json()
    expect(g.graph.edges.some((e: { source: string; target: string }) => e.source === "email:ops@example.com" && e.target === "domain:example.com")).toBe(true)
    const nf = await graphRoute.POST(req("/api/intel-graph", { method: "POST", body: { action: "fanout", id: "email:none@x.io" } }))
    expect(nf.status).toBe(404)
  })
})
