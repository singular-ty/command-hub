/**
 * SignalFrame glyph frame — GlyphSnap → SIGIL2VEC-image through the guarded SignalFrame route.
 * Uses the real identify engines when SYMTRAIN_ENGINES_DIR resolves; otherwise asserts the honest
 * engines_not_found result (CI). Never a fake classification.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { sanitizeIdentify, glyphResultContent } from "@/lib/signalframe/glyph-frame"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "sf-glyph-"))
const TOKEN = "test-operator-token-glyph-0123456789"
const saved: Record<string, string | undefined> = {}
const KEYS = ["HUB_API_TOKEN", "SIGNALFRAME_LOCAL_DEV_BUS", "GLYPHSNAP_DATA_DIR", "SECURE_MODE"]

const sigma = {
  canvas: { w: 160, h: 160 },
  strokes: [{ pointerType: "mouse", points: [[20, 20, 0, 0.5], [140, 20, 10, 0.5], [80, 80, 20, 0.5], [140, 140, 30, 0.5], [20, 140, 40, 0.5]] }],
}

describe("sanitizeIdentify / glyphResultContent", () => {
  it("strips absolute paths and keeps only measured fields", () => {
    const r = sanitizeIdentify({
      ok: true,
      badge: "TRAINED_SYMTRAIN",
      pack: { runId: "run-1", model: "m", glyphs: ["Σ", "Δ"], headline: { testAccuracy: 0.99, chance: 0.5 }, datasetSource: "procedural", packDir: "/srv/secret/packs/run-1" },
      top: [{ label: "Σ", prob: 0.7 }, { label: "Δ", prob: 0.3 }],
      embeddingDims: 128,
      neighbors: [],
      neighborsNote: "no captures directory at /home/op/local-data/glyphsnap/captures",
    })
    expect(JSON.stringify(r)).not.toMatch(/\/srv\/secret|\/home\/op/)
    expect(r).toMatchObject({ ok: true, model: "m", runId: "run-1", embeddingDims: 128 })
    const txt = glyphResultContent(r, { strokes: 1, points: 5, sha256: "ab".repeat(32) })
    expect(txt).toContain("Σ 70.0%")
    expect(txt).toMatch(/not on this drawing/)
    expect(txt).toContain("lattice_sync: false")
  })

  it("failure renders as not identified with no label", () => {
    const r = sanitizeIdentify({ ok: false, error: "engines_not_found", detail: "set SYMTRAIN_ENGINES_DIR at /opt/x/y" })
    expect(r.ok).toBe(false)
    const txt = glyphResultContent(r, { strokes: 1, points: 5 })
    expect(txt).toMatch(/not identified/)
    expect(txt).toContain("No label assigned")
    expect(txt).not.toContain("/opt/x/y")
  })
})

describe("POST /api/signalframe/glyph", () => {
  let route: typeof import("@/app/api/signalframe/glyph/route")
  let guard: typeof import("@/lib/signalframe/api-guard")
  let engines: typeof import("@/lib/glyphsnap/engines")
  beforeAll(async () => {
    for (const k of KEYS) saved[k] = process.env[k]
    process.env.GLYPHSNAP_DATA_DIR = path.join(TMP, "glyphsnap")
    route = await import("@/app/api/signalframe/glyph/route")
    guard = await import("@/lib/signalframe/api-guard")
    engines = await import("@/lib/glyphsnap/engines")
  })
  afterAll(() => {
    for (const k of KEYS) (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]))
    fs.rmSync(TMP, { recursive: true, force: true })
  })
  beforeEach(() => {
    delete process.env.HUB_API_TOKEN
    delete process.env.SIGNALFRAME_LOCAL_DEV_BUS
    guard.__resetSignalFrameGuardState()
  })
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost:3000/api/signalframe/glyph", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    })

  it("is locked by default and refuses anonymous callers when a token is set", async () => {
    expect((await route.POST(post(sigma))).status).toBe(503)
    process.env.HUB_API_TOKEN = TOKEN
    expect((await route.POST(post(sigma))).status).toBe(401)
  })

  it("rejects unknown fields and junk strokes", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const auth = { authorization: `Bearer ${TOKEN}` }
    expect((await route.POST(post({ ...sigma, label: "Σ" }, auth))).status).toBe(400)
    expect((await route.POST(post({ canvas: { w: 160, h: 160 }, strokes: [] }, auth))).status).toBe(400)
  })

  it("identifies through real engines when present, else reports engines_not_found — no paths, not stored", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const res = await route.POST(post(sigma, { authorization: `Bearer ${TOKEN}` }))
    expect(res.status).toBe(200)
    const j = await res.json()
    expect(j.query).toMatchObject({ strokes: 1, points: 5, stored: false })
    expect(j.query.png64Sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(j)).not.toMatch(/"\/(?:workspace|home|srv|tmp)\//)
    expect(JSON.stringify(j)).not.toContain(TOKEN)
    expect(fs.existsSync(path.join(TMP, "glyphsnap", "captures"))).toBe(false)
    if (engines.resolveEngines().found) {
      expect(j.identify.ok).toBe(true)
      expect(j.identify.top.length).toBeGreaterThan(0)
      expect(j.identify.embeddingDims).toBeGreaterThan(0)
    } else {
      expect(j.identify).toMatchObject({ ok: false, error: "engines_not_found" })
    }
  }, 120_000)
})
