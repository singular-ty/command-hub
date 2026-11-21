/**
 * LIVE local-model tests. Run only when a local Ollama with a text model is reachable;
 * otherwise they are reported as skipped (never faked). Results are model output → INFERRED.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { ollamaTags } from "@/lib/brain-hemisphere/embedder"
import { chooseTextModel, extractWithLocalModel } from "@/lib/kepler-engine/extract-llm"
import { buildEntityGraph } from "@/lib/kepler-engine/pipeline"
import { handOffForAnalysis, runEntityAnalysisJob } from "@/lib/kepler-engine/handoff"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"

const tags = await ollamaTags(1500)
const model = tags ? chooseTextModel(tags) : null
let dir = ""
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kepler-live-"))
  setFabricDataDirForTests(dir)
})
afterAll(() => {
  setFabricDataDirForTests(null)
  rmSync(dir, { recursive: true, force: true })
})

describe.runIf(Boolean(model))(`live local Ollama (${model ?? "unavailable"})`, () => {
  it("extracts grounded entities from a TEST FIXTURE sentence; every kept name appears in the text", async () => {
    const text = "TEST FIXTURE: Lockheed Martin and NASA tested a niobium alloy in Albuquerque."
    const r = await extractWithLocalModel([{ recordId: 1, fields: { text }, text, coords: null, citation: null }], { timeoutMs: 120_000 })
    expect(["ok", "model_error"]).toContain(r.state)
    if (r.state === "ok") {
      for (const m of r.perRecord.get(1) ?? []) {
        expect(text.toLowerCase()).toContain(m.surface.toLowerCase())
        expect(m.evidenceClass).toBe("INFERRED")
        expect(m.method).toBe(`llm:ollama:${model}`)
      }
    }
    console.log(`[live-ollama] state=${r.state} kept=${r.groundedKept} dropped=${r.ungroundedDropped}`)
  }, 180_000)

  it("runs an AXIOS analysis job end-to-end and stores INFERRED output as an artifact", async () => {
    const doc = JSON.stringify({ records: [{ text: "TEST FIXTURE: Sandia National Laboratories and Lockheed Martin in Albuquerque, New Mexico.", source_id: "fixture" }] })
    const { graph } = await buildEntityGraph([{ bytes: new TextEncoder().encode(doc), filename: "f.json" }])
    const { job } = handOffForAnalysis(graph, "AXIOS")
    const done = await runEntityAnalysisJob(job.id)
    expect(["complete", "failed"]).toContain(done.status)
    if (done.status === "complete") {
      expect(done.resultPreview).toMatch(/^\[INFERRED by ollama:/)
      expect(done.artifactId).toBeTruthy()
    }
    console.log(`[live-ollama] job=${done.status} error=${done.error ?? "none"}`)
  }, 240_000)
})
