/**
 * /api/recon/person over HTTP: fail-closed auth, gate denials before any outbound call, needs-key status without
 * leaking keys, and a gated EXIF run into the intel graph. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { NextRequest } from "next/server"
import { jpegWithExif, sampleTiff } from "./fixtures/person-recon-exif"

const TOKEN = "person-recon-route-token-9c2"
const ENV = ["HUB_API_TOKEN", "HUB_OPEN_LAB", "SECURE_MODE", "PERSON_RECON_ENABLED", "FLICKR_API_KEY", "WIGLE_API_NAME", "WIGLE_API_TOKEN", "IKY_API_URL"]
const saved: Record<string, string | undefined> = {}
const cwd0 = process.cwd()
let route: typeof import("@/app/api/recon/person/route")
let L: typeof import("@/lib/offsec/scope-ladder")
let store: typeof import("@/lib/intel-graph/store")
let graphDir = ""
let scopeId = ""
let fetchCalls: string[] = []
const realFetch = globalThis.fetch

beforeAll(async () => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "person-route-")))
  L = await import("@/lib/offsec/scope-ladder")
  store = await import("@/lib/intel-graph/store")
  route = await import("@/app/api/recon/person/route")
})
afterAll(() => process.chdir(cwd0))
beforeEach(() => {
  for (const k of ENV) {
    saved[k] = process.env[k]
    delete process.env[k]
  }
  process.env.HUB_API_TOKEN = TOKEN
  process.env.PERSON_RECON_ENABLED = "1"
  process.env.IKY_API_URL = "http://127.0.0.1:9" // discard port: iKy honestly "not running"
  graphDir = fs.mkdtempSync(path.join(os.tmpdir(), "person-graph-"))
  store.setIntelGraphDirForTests(graphDir)
  const r = L.createScope({ name: "route-scope", authorizationRef: "ROE-1", authorizedTargets: ["username:octocat", "geo:51.5007/-0.1246/300", "media:*"], operatorIdentity: "t", startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: new Date(Date.now() + 3_600_000).toISOString() })
  if (!r.ok) throw new Error(r.error)
  scopeId = r.scope.id
  L.setScopeActive(scopeId, true)
  fetchCalls = []
  globalThis.fetch = (async (u: string | URL, init?: RequestInit) => {
    fetchCalls.push(String(u))
    return realFetch(u, init)
  }) as typeof fetch
})
afterEach(() => {
  globalThis.fetch = realFetch
  store.setIntelGraphDirForTests(null)
  fs.rmSync(graphDir, { recursive: true, force: true })
  for (const [k, v] of Object.entries(saved)) (v === undefined ? delete process.env[k] : (process.env[k] = v))
})

const gate = () => ({ scopeId, acknowledged: true, lawfulBasis: "self-audit", attestation: `authorized under scope ${scopeId}`, operator: "tester" })
function req(init: { method?: string; body?: unknown; token?: string | null; form?: FormData } = {}) {
  const headers: Record<string, string> = {}
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`
  if (init.body !== undefined) headers["content-type"] = "application/json"
  return new NextRequest(new URL("/api/recon/person", "http://localhost:3000"), { method: init.method || (init.body || init.form ? "POST" : "GET"), headers, body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) })
}
const outbound = () => fetchCalls.filter((u) => !u.startsWith("http://127.0.0.1:9"))

describe("/api/recon/person", () => {
  it("fails closed without the hub token", async () => {
    expect((await route.GET(req({ token: null }))).status).toBe(401)
    expect((await route.POST(req({ token: null, body: { capability: "username", username: "octocat", ...gate() } }))).status).toBe(401)
  })
  it("status: honest needs-key / iKy not running, typed scope targets, keys never echoed", async () => {
    process.env.WIGLE_API_NAME = "AIDsecretname"
    process.env.WIGLE_API_TOKEN = "wigle-secret-token-zz"
    const res = await route.GET(req())
    const text = await res.text()
    expect(res.status).toBe(200)
    expect(text).not.toContain("wigle-secret-token-zz")
    expect(text).not.toContain("AIDsecretname")
    const d = JSON.parse(text)
    expect(d.enabled).toBe(true)
    expect(d.geoSources).toEqual({ nominatim: "ready", wikimediaCommons: "ready", flickr: "needs-key", wigle: "ready" })
    expect(d.iky.running).toBe(false)
    expect(Object.keys(d.lawfulBases)).toEqual(["authorized-engagement", "subject-consent", "self-audit", "legal-process"])
    expect(d.scopes.find((s: { id: string }) => s.id === scopeId).reconTargets).toEqual(["username:octocat", "geo:51.5007/-0.1246/300", "media:*"])
  })
  it("every gate denial happens before any outbound request", async () => {
    const post = async (body: Record<string, unknown>) => {
      const r = await route.POST(req({ body }))
      return { status: r.status, ...(await r.json()) }
    }
    delete process.env.PERSON_RECON_ENABLED
    expect(await post({ capability: "username", username: "octocat", ...gate() })).toMatchObject({ status: 423, error: "stage1_locked" })
    process.env.PERSON_RECON_ENABLED = "1"
    expect(await post({ capability: "username", username: "octocat", ...gate(), acknowledged: false })).toMatchObject({ status: 412, error: "lawful_use_ack_required" })
    expect(await post({ capability: "username", username: "torvalds", ...gate() })).toMatchObject({ status: 403, error: "stage2_subject_not_in_scope" })
    expect(await post({ capability: "geo", lat: 48.8584, lon: 2.2945, ...gate() })).toMatchObject({ status: 403, error: "stage2_subject_not_in_scope" })
    expect(await post({ capability: "geo", address: "10 Downing St", ...gate(), acknowledged: false })).toMatchObject({ status: 412 })
    expect(await post({ capability: "username", username: "octocat", ...gate(), attestation: "pls" })).toMatchObject({ status: 403, stage: 3 })
    expect(await post({ capability: "nope", ...gate() })).toMatchObject({ status: 400, error: "unknown_capability" })
    expect(outbound()).toEqual([])
    const denials = L.readAudit(100).filter((a) => a.capability.startsWith("person-recon:") && !a.allowed)
    expect(denials.length).toBeGreaterThanOrEqual(6)
  })
  it("EXIF: gated multipart extraction (in memory) cross-linked into the intel graph, no outbound calls", async () => {
    const jpg = jpegWithExif(sampleTiff())
    const fd = new FormData()
    fd.set("capability", "exif")
    fd.set("file", new File([new Uint8Array(jpg)], "evidence.jpg", { type: "image/jpeg" }))
    fd.set("reverse", "0")
    fd.set("toGraph", "1")
    for (const [k, v] of Object.entries(gate())) fd.set(k, String(v))
    const res = await route.POST(req({ form: fd }))
    const d = await res.json()
    expect(res.status).toBe(200)
    expect(d.meta.gps).toMatchObject({ lat: 51.5007, lon: -0.1246 })
    expect(d.meta.device).toBe("TestCam Model X1")
    expect(d.graph.addedNodes).toBeGreaterThan(0)
    expect(outbound()).toEqual([])
    const g = store.loadIntelGraph()
    expect(g.nodes.some((n) => n.props && JSON.stringify(n.props).includes(d.meta.sha256))).toBe(true)
    expect(fs.readdirSync(graphDir).some((f) => f.endsWith(".jpg"))).toBe(false)
    const allow = L.readAudit(20).find((a) => a.capability === "person-recon:exif" && a.allowed)
    expect(allow?.target).toBe("media:*")
  })
  it("EXIF multipart without a file is rejected (400)", async () => {
    const fd = new FormData()
    fd.set("capability", "exif")
    for (const [k, v] of Object.entries(gate())) fd.set(k, String(v))
    expect((await route.POST(req({ form: fd }))).status).toBe(400)
  })
})
