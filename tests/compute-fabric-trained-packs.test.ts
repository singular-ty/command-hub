/**
 * Σ3D-SYMTRAIN trained packs in the artifact registry.
 * Fixtures are the real metrics.json / lesson.json from engines run
 * 20261115T074511Z-11d2d01c (sha256 pinned below), not hand-written numbers.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { recordArtifact, sha256Bytes } from "@/lib/compute-fabric/artifacts"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { latestVerifiedTrainedPack, listTrainedPacks } from "@/lib/compute-fabric/trained-packs"
import { buildSymtrainJobBody, runPodRunUrl, runPodSubmitJob } from "@/lib/compute-fabric/runpod"

const RUN = "20261115T074511Z-11d2d01c"
const FIX = path.join(__dirname, "fixtures", "symtrain")
const METRICS_SHA = "6c29059b2d7dee747958c8f9d830e4b7d270dd26e4b93ea9c46cd90b6d0df815"

describe("symtrain trained packs", () => {
  let dir: string
  let env: Record<string, string>
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "fabric-symtrain-"))
    env = { COMPUTE_FABRIC_DATA_DIR: dir }
    setFabricDataDirForTests(dir)
  })
  afterEach(() => {
    setFabricDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  function register(file: "metrics" | "lesson") {
    const bytes = readFileSync(path.join(FIX, `${file}.json`))
    return recordArtifact(
      { content: new Uint8Array(bytes), mime: "application/json", sourceNodeId: "hub-local", model: "symtrain-glyph-mlp-v1", label: `symtrain:trained_pack:${RUN}:${file}`, id: `symtrain-${RUN}-${file}` },
      env,
    )
  }

  it("fixture is the real run output", () => {
    expect(sha256Bytes(new Uint8Array(readFileSync(path.join(FIX, "metrics.json"))))).toBe(METRICS_SHA)
  })

  it("lists a verified pack with numbers read from the stored metrics", () => {
    expect(latestVerifiedTrainedPack(env)).toBeNull()
    register("metrics")
    register("lesson")
    const packs = listTrainedPacks(env)
    expect(packs).toHaveLength(1)
    const p = packs[0]
    const m = JSON.parse(readFileSync(path.join(FIX, "metrics.json"), "utf8"))
    expect(p.verified).toBe(true)
    expect(p.dryRun).toBe(false)
    expect(p.runId).toBe(RUN)
    expect(p.testAccuracy).toBe(m.final.test.accuracy)
    expect(p.datasetSource).toBe("procedural-from-installed-fonts")
    expect(p.glyphs).toContain("Σ")
    expect(latestVerifiedTrainedPack(env)?.runId).toBe(RUN)
  })

  it("refuses a pack whose stored bytes were changed", () => {
    const rec = register("metrics")
    const m = JSON.parse(readFileSync(rec.storagePath, "utf8"))
    m.final.test.accuracy = 1
    writeFileSync(rec.storagePath, JSON.stringify(m))
    const p = listTrainedPacks(env)[0]
    expect(p.verified).toBe(false)
    expect(p.problems.join(" ")).toMatch(/sha256 mismatch/)
    expect(latestVerifiedTrainedPack(env)).toBeNull()
  })

  it("refuses a dry-run metrics artifact", () => {
    recordArtifact({ content: JSON.stringify({ dryRun: true, final: {} }), mime: "application/json", sourceNodeId: "hub-local", label: `symtrain:trained_pack:dry:metrics` }, env)
    const p = listTrainedPacks(env)[0]
    expect(p.verified).toBe(false)
    expect(p.problems).toContain("metrics.dryRun is not false")
  })
})

describe("RunPod symtrain job submit", () => {
  it("sends nothing when no endpoint is configured", async () => {
    let called = false
    const r = await runPodSubmitJob(buildSymtrainJobBody([]), {
      env: {},
      postJson: async () => {
        called = true
        return { ok: true, status: 200, body: {} }
      },
    })
    expect(r.status).toBe("not_configured")
    expect(r.submitted).toBe(false)
    expect(called).toBe(false)
  })

  it("builds the /run URL and body from the shared env contract", () => {
    expect(runPodRunUrl({ env: { RUNPOD_ENDPOINT: "https://api.runpod.ai/v2/abc/" } })).toBe("https://api.runpod.ai/v2/abc/run")
    expect(runPodRunUrl({ env: {} })).toBeNull()
    expect(buildSymtrainJobBody([{ id: "x" }], { epochs: 2 })).toEqual({ input: { task: "symtrain.train_real", lessonPacks: [{ id: "x" }], spec: { epochs: 2 } } })
  })
})
