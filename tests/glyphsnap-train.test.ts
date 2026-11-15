/**
 * Approved training jobs + identify. The end-to-end block runs the real engines trainer and
 * needs SYMTRAIN_ENGINES_DIR + SYMTRAIN_PYTHON (numpy, pillow, jsonschema); it is skipped,
 * not faked, when they are absent.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { mintCommanderToken } from "@/lib/security/commander-token"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { latestVerifiedTrainedPack } from "@/lib/compute-fabric/trained-packs"
import { resolveEngines } from "@/lib/glyphsnap/engines"
import { identifyDrawing } from "@/lib/glyphsnap/identify"
import { addLabel, saveCapture, setGlyphSnapDirForTests } from "@/lib/glyphsnap/store"
import { TRAIN_ACTION, getTrainJob, rejectTrain, requestTrain, startApprovedTrain, trainTarget } from "@/lib/glyphsnap/train-jobs"
import { capture, testStrokes } from "./glyphsnap-helpers"

const SECRET = "test-commander-secret-0123456789abcdef"
let prevSecret: string | undefined

function fill(perClass: Record<string, ["circle" | "cross" | "zigzag", number]>) {
  let seed = 1
  for (const [label, [kind, n]] of Object.entries(perClass)) for (let i = 0; i < n; i++) saveCapture(capture(label, kind, seed++))
}

describe("glyphsnap approved training", () => {
  let dir: string
  let fabric: string
  beforeAll(() => {
    prevSecret = process.env.COMMANDER_TOKEN_SECRET
    process.env.COMMANDER_TOKEN_SECRET = SECRET
  })
  afterAll(() => {
    if (prevSecret === undefined) delete process.env.COMMANDER_TOKEN_SECRET
    else process.env.COMMANDER_TOKEN_SECRET = prevSecret
  })
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "glyphsnap-train-"))
    fabric = mkdtempSync(path.join(tmpdir(), "glyphsnap-fabric-"))
    setGlyphSnapDirForTests(dir)
    setFabricDataDirForTests(fabric)
  })
  afterEach(() => {
    setGlyphSnapDirForTests(null)
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
    rmSync(fabric, { recursive: true, force: true })
  })

  it("refuses to queue below the per-class minimum and reports counts", () => {
    fill({ Σ: ["circle", 6], Δ: ["cross", 2] })
    try {
      requestTrain({ minPerClass: 5 })
      throw new Error("should have refused")
    } catch (e: any) {
      expect(e.message).toMatch(/Δ 2\/5/)
      expect(e.details.perClassCounts).toEqual({ Δ: 2, Σ: 6 })
    }
  })

  it("queues a job awaiting approval with a schema-shaped lesson pack; nothing runs yet", () => {
    fill({ Σ: ["circle", 5], Δ: ["cross", 5] })
    const job = requestTrain({ minPerClass: 5 })
    expect(job.status).toBe("awaiting_approval")
    const lp = JSON.parse(readFileSync(job.lessonPackPath, "utf8"))
    expect(lp.hold).toBe("HOLD_VYRNA_UNSYNC")
    expect(lp.lattice_sync).toBe(false)
    expect(lp.modality).toBe("sigil2vec")
    const spec = JSON.parse(lp.content).symtrain
    expect(spec.data_source).toBe("glyphsnap_captures")
    expect(spec.dataset_sha256).toBe(job.datasetSha256)
    expect(spec.labels.sort()).toEqual(["Δ", "Σ"])
    expect(existsSync(path.join(dir, "packs"))).toBe(false)
  })

  it("will not run without a valid, matching, single-use Commander token", () => {
    fill({ Σ: ["circle", 5], Δ: ["cross", 5] })
    const job = requestTrain({ minPerClass: 5 })
    expect(() => startApprovedTrain(job.id, null)).toThrow(/approval rejected/)
    const wrongTarget = mintCommanderToken({ action: TRAIN_ACTION, target: "glyphsnap-job:other", ref: job.datasetSha256 })
    expect(() => startApprovedTrain(job.id, wrongTarget)).toThrow(/target_mismatch/)
    const wrongRef = mintCommanderToken({ action: TRAIN_ACTION, target: trainTarget(job.id), ref: "0".repeat(64) })
    expect(() => startApprovedTrain(job.id, wrongRef)).toThrow(/ref_mismatch/)
    expect(getTrainJob(job.id)?.status).toBe("awaiting_approval")
  })

  it("refuses when the dataset changed after the request", () => {
    fill({ Σ: ["circle", 5], Δ: ["cross", 5] })
    const job = requestTrain({ minPerClass: 5 })
    saveCapture(capture("Σ", "circle", 99))
    const tok = mintCommanderToken({ action: TRAIN_ACTION, target: trainTarget(job.id), ref: job.datasetSha256 })
    expect(() => startApprovedTrain(job.id, tok)).toThrow(/dataset changed/)
  })

  it("reject closes the job", () => {
    fill({ Σ: ["circle", 5], Δ: ["cross", 5] })
    const job = requestTrain({ minPerClass: 5 })
    expect(rejectTrain(job.id).status).toBe("rejected")
  })

  const engines = resolveEngines()
  const e2e = Boolean(process.env.SYMTRAIN_ENGINES_DIR && process.env.SYMTRAIN_PYTHON && engines.found)
  it.skipIf(!e2e)(
    "end to end: approved job trains for real, registers a verified pack, identify uses it",
    async () => {
      // custom labels for the three test shapes
      for (const l of ["circle", "cross", "zigzag"]) addLabel(l)
      fill({ circle: ["circle", 8], cross: ["cross", 8], zigzag: ["zigzag", 8] })
      const job = requestTrain({ minPerClass: 6, epochs: 25, seed: 5 })
      const tok = mintCommanderToken({ action: TRAIN_ACTION, target: trainTarget(job.id), ref: job.datasetSha256 })
      const { job: running, done } = startApprovedTrain(job.id, tok)
      expect(running.status).toBe("running")
      const fin = await done
      expect(fin.error).toBeNull()
      expect(fin.status).toBe("complete")
      expect(fin.result?.dryRun).toBe(false)
      expect(fin.result?.perClassCaptureCounts).toEqual({ circle: 8, cross: 8, zigzag: 8 })
      expect(fin.fabricArtifactIds).toHaveLength(3)
      const pack = latestVerifiedTrainedPack()
      expect(pack?.verified).toBe(true)
      expect(pack?.datasetSource).toBe("glyphsnap_captures")
      expect(pack?.runId).toBe(fin.runId)
      // token is single use
      expect(() => startApprovedTrain(job.id, tok)).toThrow()
      const id = await identifyDrawing({ canvas: { w: 360, h: 360 }, strokes: testStrokes("circle", 777) })
      expect(id.ok).toBe(true)
      expect(id.packChoice).toBe("glyphsnap_captures")
      expect(id.badge).toBe("TRAINED_SYMTRAIN")
      expect(id.pack.runId).toBe(fin.runId)
      expect(id.embeddingDims).toBe(128)
      expect(id.top.length).toBeGreaterThan(0)
      expect(id.neighbors.length).toBe(3)
    },
    300_000,
  )
})
