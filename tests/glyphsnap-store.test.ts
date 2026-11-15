import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  CaptureValidationError,
  DEFAULT_LABELS,
  addLabel,
  datasetSha256,
  deleteCapture,
  glyphSnapDir,
  listCaptures,
  listLabels,
  perClassCounts,
  saveCapture,
  setGlyphSnapDirForTests,
  trainingReadiness,
} from "@/lib/glyphsnap/store"
import { capture } from "./glyphsnap-helpers"

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex")

describe("glyphsnap store", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "glyphsnap-"))
    setGlyphSnapDirForTests(dir)
  })
  afterEach(() => {
    setGlyphSnapDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  it("starts empty: no pre-filled drawings, default label set present", () => {
    expect(listCaptures()).toEqual([])
    expect(perClassCounts()).toEqual({})
    expect(listLabels().defaults).toEqual([...DEFAULT_LABELS])
    expect(existsSync(path.join(dir, "captures"))).toBe(false)
  })

  it("saves strokes + 32/64 PNGs with SHA-256 metadata", () => {
    const m = saveCapture(capture("Σ", "circle", 1))
    const d = path.join(dir, "captures", m.id)
    expect(m.schema).toBe("glyphsnap.capture/v1")
    expect(sha(readFileSync(path.join(d, "glyph64.png")))).toBe(m.files.png64.sha256)
    expect(sha(readFileSync(path.join(d, "glyph32.png")))).toBe(m.files.png32.sha256)
    expect(sha(readFileSync(path.join(d, "strokes.json")))).toBe(m.files.strokes.sha256)
    expect(m.strokeCount).toBe(1)
    expect(m.pointerTypes).toEqual(["pen"])
    const list = listCaptures({ thumbs: true })
    expect(list[0].verified).toBe(true)
    expect(list[0].thumb?.startsWith("data:image/png;base64,")).toBe(true)
  })

  it("rejects empty, unknown-label, dot, and out-of-canvas input", () => {
    expect(() => saveCapture({ ...capture("Σ", "circle", 1), strokes: [] })).toThrow(CaptureValidationError)
    expect(() => saveCapture(capture("not-a-label", "circle", 1))).toThrow(/unknown label/)
    expect(() => saveCapture({ label: "Σ", canvas: { w: 360, h: 360 }, strokes: [{ pointerType: "pen", points: [[100, 100, 0, 0.5], [101, 100, 5, 0.5]] }] })).toThrow(/too small/)
    expect(() => saveCapture({ label: "Σ", canvas: { w: 360, h: 360 }, strokes: [{ pointerType: "pen", points: [[10, 10, 0, 0.5], [900, 10, 5, 0.5]] }] })).toThrow(/outside/)
    expect(listCaptures()).toEqual([])
  })

  it("custom labels, per-class counts, delete", () => {
    expect(addLabel("my-sigil")).toContain("my-sigil")
    const a = saveCapture(capture("my-sigil", "zigzag", 1))
    saveCapture(capture("Δ", "cross", 2))
    expect(perClassCounts()).toEqual({ "my-sigil": 1, Δ: 1 })
    expect(deleteCapture(a.id)).toBe(true)
    expect(perClassCounts()).toEqual({ Δ: 1 })
    expect(() => deleteCapture("../etc")).toThrow(CaptureValidationError)
  })

  it("dataset fingerprint matches the engines formula and changes on edits", () => {
    const caps = [saveCapture(capture("Σ", "circle", 1)), saveCapture(capture("Δ", "cross", 2))]
    const lines = [...caps].sort((x, y) => (x.id < y.id ? -1 : 1)).map((c) => `${c.id}\t${c.label}\t${c.files.png64.sha256}\n`).join("")
    const before = datasetSha256()
    expect(before).toBe(createHash("sha256").update(lines, "utf8").digest("hex"))
    saveCapture(capture("Σ", "circle", 3))
    expect(datasetSha256()).not.toBe(before)
  })

  it("tampered capture is unverified and blocks training readiness", () => {
    const m = saveCapture(capture("Σ", "circle", 1))
    writeFileSync(path.join(glyphSnapDir(), "captures", m.id, "glyph64.png"), Buffer.from("tampered"))
    expect(listCaptures()[0].verified).toBe(false)
    expect(trainingReadiness(["Σ", "Δ"], 5).reasons.join(" ")).toMatch(/SHA-256/)
  })

  it("readiness refuses below the per-class minimum with counts (hard floor 5)", () => {
    for (let i = 0; i < 5; i++) saveCapture(capture("Σ", "circle", i))
    for (let i = 0; i < 3; i++) saveCapture(capture("Δ", "cross", i))
    const r = trainingReadiness(["Σ", "Δ"], 1)
    expect(r.minimum).toBe(5)
    expect(r.ready).toBe(false)
    expect(r.short).toEqual([{ label: "Δ", have: 3, need: 5 }])
    expect(trainingReadiness(["Σ"], 5).reasons).toContain("pick at least 2 labels")
  })
})
