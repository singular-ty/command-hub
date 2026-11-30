import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { latticeCoord } from "@/lib/harmonic/lattice"
import { affectFromChroma } from "@/lib/harmonic/affect"
import { buildSigilState, getDriftReference, getLatestSigil, getRecallInjection, laneState, persistSigilState, resetSigilForTests, setDriftReference, setLatestSigil, setRecallInjection, sigilIntegrityError, sigilRestoredLanes } from "@/lib/companion-ai/sigil"
import { sigilStateFile } from "@/lib/companion-ai/anchors"
import { C3L } from "@/lib/shdl/constraint/c3-l"
import { localEmbedder } from "@/lib/brain-hemisphere/embedder"

let dir = ""
const DAY = 24 * 3600_000
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sigst-"))
  process.env.COMPANION_DATA_DIR = dir
  process.env.COMPANION_MEMORY_KEY = "d".repeat(64)
  resetSigilForTests()
})
afterEach(() => {
  delete process.env.COMPANION_DATA_DIR
  delete process.env.COMPANION_MEMORY_KEY
  resetSigilForTests()
  fs.rmSync(dir, { recursive: true, force: true })
})

const mk = () => buildSigilState({ model: "m", prompt: "build the lattice", reply: "we will build it tomorrow", affect: affectFromChroma([[1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]]), glyphsIn: [], glyphsOut: [{ logoform: "G", lattice: latticeCoord("we will build it tomorrow, I remember the plan") }], recall: [], periodMs: DAY })

describe("header state persistence (encrypted, fail-closed)", () => {
  it("latest sigil, lane calibration, reference and recall survive a restart", async () => {
    const s = await mk()
    setLatestSigil(s, "reply text")
    setDriftReference({ anchorId: "anc_x", vector14: s.lattice.vector14, setAt: 1, baselineKey: "companion:anchor", baselineText: "reply text", source: "mark" })
    setRecallInjection({ anchorId: "anc_x", name: "n", glyphs: ["G"], lane: "build", cell: null, affect: "open", memories: [], setAt: 1 })
    expect(fs.readFileSync(sigilStateFile(), "utf8")).not.toContain("reply text")
    resetSigilForTests() // simulated restart
    expect(getLatestSigil()?.at).toBe(s.at)
    expect(getDriftReference()?.anchorId).toBe("anc_x")
    expect(getRecallInjection()?.name).toBe("n")
    expect(sigilRestoredLanes()).toBeGreaterThan(0)
  })
  it("C3L snapshot/restore keeps calibration progress", async () => {
    const a = new C3L({ embedder: localEmbedder })
    for (let i = 0; i < 4; i++) await laneState("deploy the build", "build deployed", a)
    const b = new C3L({ embedder: localEmbedder })
    expect(b.restoreCalibration(a.calibrationSnapshot())).toBe(a.laneIds().length)
    const next = await laneState("deploy the build", "build deployed", b)
    expect(next?.samples).toBe(5)
  })
  it("corrupt state → locked, nothing restored, and no write-back", async () => {
    setLatestSigil(await mk(), "r")
    fs.writeFileSync(sigilStateFile(), "garbage")
    resetSigilForTests()
    expect(getLatestSigil()).toBeNull()
    expect(sigilIntegrityError()).toMatch(/truncated|JSON|envelope/)
    expect(persistSigilState().ok).toBe(false)
    expect(fs.readFileSync(sigilStateFile(), "utf8")).toBe("garbage")
  })
  it("wrong key → locked (decrypt_failed), never empty-and-overwrite", async () => {
    setLatestSigil(await mk(), "r")
    const before = fs.readFileSync(sigilStateFile(), "utf8")
    process.env.COMPANION_MEMORY_KEY = "e".repeat(64)
    resetSigilForTests()
    expect(sigilIntegrityError()).toMatch(/decrypt/)
    setLatestSigil(await mk(), "r2")
    expect(fs.readFileSync(sigilStateFile(), "utf8")).toBe(before)
  })
})
