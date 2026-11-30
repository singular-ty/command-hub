import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { latticeCoord } from "@/lib/harmonic/lattice"
import { affectFromChroma } from "@/lib/harmonic/affect"
import { buildSigilState, cymaticFromChord, latticeDistance, latticeProjection, noteToMidi, resetSigilForTests, setLatestSigil } from "@/lib/companion-ai/sigil"
import { AnchorStoreError, anchorFromState, anchorPlacement, anchorsFile, readAnchors, saveAnchor, HEIGHT_PER_PERIOD, SPIRAL_RHO } from "@/lib/companion-ai/anchors"

const DAY = 24 * 3600_000
let dir = ""
const env = () => ({ COMPANION_DATA_DIR: dir, COMPANION_MEMORY_KEY: "a".repeat(64) })

async function state(text = "I will build and deploy the lattice tomorrow, we are proud of the clean fix") {
  const chroma = [[1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]]
  const affect = affectFromChroma(chroma)!
  const lc = latticeCoord(text)
  return buildSigilState({ model: "test-model", prompt: "fix the lattice", reply: text, affect, glyphsIn: [{ logoform: "A" }], glyphsOut: [{ logoform: "B", lattice: lc }], recall: [{ logoform: "R", score: 0.7, atMs: Date.now() - DAY / 2 }], periodMs: DAY })
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sigil-"))
  resetSigilForTests()
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("lattice projection (7×7)", () => {
  it("picks argmax |spiralDist[i]·signals7[j]| and is deterministic", () => {
    const c = latticeCoord("I remember the archive we built before, history matters")
    const a = latticeProjection([c]), b = latticeProjection([c])
    expect(a).toEqual(b)
    expect(a.cell).not.toBeNull()
    const flat = a.cells.flat().map(Math.abs)
    expect(Math.abs(a.cell!.value)).toBe(Math.max(...flat))
    expect(a.cells[a.cell!.row][a.cell!.col]).toBe(a.cell!.value)
    expect(a.vector14).toHaveLength(14)
  })
  it("no keywords → no cell (never a guessed cell)", () => {
    expect(latticeProjection([latticeCoord("zzz qqq")]).cell).toBeNull()
    expect(latticeProjection([]).cell).toBeNull()
  })
  it("lattice distance is (1 − cos)/2, null for zero vectors", () => {
    expect(latticeDistance([1, 0], [1, 0])).toBe(0)
    expect(latticeDistance([1, 0], [-1, 0])).toBe(1)
    expect(latticeDistance([0, 0], [1, 0])).toBeNull()
  })
})

describe("sigil state", () => {
  it("re-derives the same cymatic pattern the computed affect used", async () => {
    const s = await state()
    expect(s.affect?.felt).toBe(false)
    expect(s.cymatic!.sandFraction).toBe(s.affect!.sandFraction)
    expect(s.cymatic!.energy).toHaveLength(32 * 32)
    expect(s.dominantHz).toBe(s.frequenciesHz[0])
    expect(s.lane?.layer).toBe("C³-L")
    expect(s.spiral.points[0].turnsAgo).toBeCloseTo(0.5, 2)
  })
  it("note parsing round-trips and rejects junk", () => {
    expect(noteToMidi("C4")).toBe(60)
    expect(noteToMidi("A4")).toBe(69)
    expect(noteToMidi("H2")).toBeNull()
    expect(cymaticFromChord(["C4", "junk"])).toBeNull()
  })
})

describe("anchor persistence (integrity)", () => {
  it("not initialised → empty + initialized:false; save then read back", async () => {
    expect(readAnchors(env())).toEqual({ initialized: false, anchors: [] })
    const s = await state()
    await saveAnchor(anchorFromState(s, "reply"), env())
    const r = readAnchors(env())
    expect(r.initialized).toBe(true)
    expect(r.anchors).toHaveLength(1)
    expect(r.anchors[0].imageSvg).toContain("<svg")
    expect(fs.readFileSync(anchorsFile(env()), "utf8")).not.toContain("reply")
  })
  it("wrong key → decrypt_failed error, never empty; and the write is refused", async () => {
    await saveAnchor(anchorFromState(await state(), "r"), env())
    const bad = { ...env(), COMPANION_MEMORY_KEY: "b".repeat(64) }
    expect(() => readAnchors(bad)).toThrowError(AnchorStoreError)
    try { readAnchors(bad) } catch (e) { expect((e as AnchorStoreError).code).toBe("decrypt_failed") }
    await expect(saveAnchor(anchorFromState(await state(), "r"), bad)).rejects.toThrow(AnchorStoreError)
    expect(readAnchors(env()).anchors).toHaveLength(1)
  })
  it("missing key with an existing store → key_missing error", async () => {
    await saveAnchor(anchorFromState(await state(), "r"), env())
    expect(() => readAnchors({ COMPANION_DATA_DIR: dir })).toThrow(/key/)
  })
  it("truncated store → error, not empty", async () => {
    await saveAnchor(anchorFromState(await state(), "r"), env())
    const f = anchorsFile(env())
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").slice(0, 40))
    expect(() => readAnchors(env())).toThrowError(AnchorStoreError)
  })
  it("interrupted write (stray tmp) leaves the store intact; second save keeps a .bak", async () => {
    await saveAnchor(anchorFromState(await state(), "r"), env())
    fs.writeFileSync(`${anchorsFile(env())}.999.dead.tmp`, "partial")
    await saveAnchor(anchorFromState(await state(), "r2"), env())
    expect(readAnchors(env()).anchors).toHaveLength(2)
    expect(fs.existsSync(`${anchorsFile(env())}.bak`)).toBe(true)
  })
  it("store missing but backup present → error (no silent reset)", async () => {
    await saveAnchor(anchorFromState(await state(), "r"), env())
    await saveAnchor(anchorFromState(await state(), "r"), env())
    fs.rmSync(anchorsFile(env()))
    expect(() => readAnchors(env())).toThrow(/backup|bak/)
  })
  it("concurrent saves are serialised (no lost anchors)", async () => {
    const s = await state()
    await Promise.all(Array.from({ length: 5 }, (_, i) => saveAnchor(anchorFromState(s, `r${i}`), env())))
    expect(readAnchors(env()).anchors).toHaveLength(5)
  })
})

describe("anchor → constellation placement", () => {
  it("x/z from lattice cell + spiral phase, y from time since the first anchor", () => {
    const a = { id: "a", at: 2 * DAY, spiral: { periodMs: DAY, theta: 0, x: 1, y: 0, recall: [] }, lattice: { cell: { row: 1, col: 5, spiral: "Ontological", signal: "temporal", value: 0.2 }, vector14: [] } }
    const p = anchorPlacement(a, 0)
    expect(p).toEqual({ id: "a", x: 2 + SPIRAL_RHO, z: -2, y: 2 * HEIGHT_PER_PERIOD, onLattice: true })
    const off = anchorPlacement({ ...a, lattice: { cell: null, vector14: [] } }, 2 * DAY)
    expect(off.onLattice).toBe(false)
    expect(off.y).toBe(0)
  })
})

describe("/api/companion/sigil auth + flow", () => {
  it("refuses without a token (non-loopback host) and with a wrong token", async () => {
    const { GET, POST } = await import("@/app/api/companion/sigil/route")
    delete process.env.HUB_API_TOKEN
    expect([401, 403, 503]).toContain((await GET(new Request("http://10.0.0.5/api/companion/sigil", { headers: { host: "10.0.0.5" } }))).status)
    process.env.HUB_API_TOKEN = "sigil-test-token-0123456789abcdef"
    expect([401, 403]).toContain((await POST(new Request("http://10.0.0.5/api/companion/sigil", { method: "POST", headers: { host: "10.0.0.5", authorization: "Bearer wrong" }, body: JSON.stringify({ action: "mark" }) }))).status)
    delete process.env.HUB_API_TOKEN
  })
  it("with the token: mark before any reply → 409; after a state → anchor saved and placed", async () => {
    process.env.COMPANION_DATA_DIR = dir
    process.env.COMPANION_MEMORY_KEY = "c".repeat(64)
    process.env.HUB_API_TOKEN = "sigil-test-token-0123456789abcdef"
    const h = { host: "10.0.0.5", authorization: "Bearer sigil-test-token-0123456789abcdef", "content-type": "application/json" }
    const { GET, POST } = await import("@/app/api/companion/sigil/route")
    const r0 = await POST(new Request("http://10.0.0.5/api/companion/sigil", { method: "POST", headers: h, body: JSON.stringify({ action: "mark" }) }))
    expect(r0.status).toBe(409)
    setLatestSigil(await state(), "the reply")
    const r1 = await POST(new Request("http://10.0.0.5/api/companion/sigil", { method: "POST", headers: h, body: JSON.stringify({ action: "mark" }) }))
    const d1 = await r1.json()
    expect(d1.ok).toBe(true)
    const d2 = await (await GET(new Request("http://10.0.0.5/api/companion/sigil", { headers: h }))).json()
    expect(d2.anchors).toHaveLength(1)
    expect(d2.anchors[0].placement.id).toBe(d1.anchor.id)
    expect(d2.returnToSelf.distance).toBe(0)
    delete process.env.HUB_API_TOKEN
    delete process.env.COMPANION_DATA_DIR
    delete process.env.COMPANION_MEMORY_KEY
  })
})
