import { describe, it, expect, beforeAll, afterAll } from "vitest"
import "fake-indexeddb/auto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { buildEntityGraph } from "@/lib/kepler-engine/pipeline"
import { heimdallCorrelate } from "@/lib/kepler-engine/relationships"
import { graphToKeplerDatasets, echoPulseToKeplerDataset } from "@/lib/kepler-engine/kepler-format"
import { saveGraph, listGraphs, loadGraph, setKeplerDataDirForTests } from "@/lib/kepler-engine/store"
import { openKeplerCache, cacheGraph, readCachedGraph, graphsContaining, setMapState, getMapState } from "@/lib/kepler-engine/idb-cache"
import { handOffForAnalysis, runEntityAnalysisJob } from "@/lib/kepler-engine/handoff"
import { setFabricDataDirForTests } from "@/lib/compute-fabric/store"
import { getFabricJob } from "@/lib/compute-fabric/jobs"
import { analyzeArtifact } from "@/lib/echopulse"

const enc = (s: string) => new TextEncoder().encode(s)
let dir = ""
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kepler-"))
  setKeplerDataDirForTests(path.join(dir, "kepler"))
  setFabricDataDirForTests(path.join(dir, "fabric"))
})
afterAll(() => {
  setKeplerDataDirForTests(null)
  setFabricDataDirForTests(null)
  rmSync(dir, { recursive: true, force: true })
})

const SUBJECT_DOC = JSON.stringify({ records: [
  { subject: "Sandia National Laboratories", subject_type: "organization", text: "TEST FIXTURE: Sandia National Laboratories works with Lockheed Martin in Albuquerque, New Mexico on niobium.", source_kind: "website-page", source_id: "fixture/a.html", source_date: "2024-10-13" },
  { subject: "", text: "TEST FIXTURE: Lockheed Martin and Sandia National Laboratories again.", source_kind: "vault-conversation", source_id: "conv-1", source_date: "2024-11-11" },
] })

describe("entity graph pipeline", () => {
  it("builds entities, stated + candidate edges, and gazetteer geo with provenance", async () => {
    const { graph } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "fixture.json", operation: "TEST" }])
    expect(graph.validation.ok).toBe(true)
    const snl = graph.entities.find((e) => e.id === "organization:sandia-national-laboratories")!
    expect(new Set(snl.mentions.map((m) => m.citation?.id))).toEqual(new Set(["conv-1", "fixture/a.html"]))
    expect(snl.mentions.every((m) => m.datasetId === graph.datasets[0].datasetId && m.recordId >= 1)).toBe(true)
    const stated = graph.relationships.find((r) => r.type === "mentions" && r.from === snl.id && r.to === "organization:lockheed-martin")!
    expect(stated.evidenceClass).toBe("DOCUMENTED")
    expect(stated.candidate).toBe(false)
    const co = graph.relationships.find((r) => r.type === "co-mentioned" && [r.from, r.to].includes("organization:lockheed-martin") && [r.from, r.to].includes(snl.id))!
    expect(co.evidenceClass).toBe("CORRELATED")
    expect(co.candidate).toBe(true)
    expect(co.weight).toBe(2)
    const abq = graph.entities.find((e) => e.type === "location" && e.name.startsWith("Albuquerque"))!
    expect(abq.geo?.method).toBe("gazetteer-qualified")
    expect(abq.geo?.geonameId).toBe("5454711")
    const corr = heimdallCorrelate(graph.entities, graph.relationships)
    expect(corr.candidates.every((c) => c.evidenceClass === "CORRELATED")).toBe(true)
    expect(corr.temporalOverlap.length).toBeGreaterThan(0)
  })

  it("entity-table CSV: data coordinates win and keep the row's evidence class", async () => {
    const bytes = new Uint8Array(readFileSync("tests/fixtures/kepler/test-fixture-entities.csv"))
    const { graph } = await buildEntityGraph([{ bytes, filename: "test-fixture-entities.csv" }])
    const a = graph.entities.find((e) => e.name === "TEST FIXTURE Site A")!
    expect(a.geo).toMatchObject({ lat: 35, lon: -106, method: "data-coordinates", evidenceClass: "OBSERVED" })
    expect(graph.entities.find((e) => e.name === "TEST FIXTURE bad coords")!.geo).toBeNull()
  })

  it("Kepler datasets: only geo'd entities placed, confidence blank, evidence + method carried", async () => {
    const { graph } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "fixture.json" }])
    const [nodes, edges] = graphToKeplerDatasets(graph)
    const f = nodes.data.fields.map((x) => x.name)
    expect(f).toEqual(expect.arrayContaining(["name", "latitude", "longitude", "evidence", "geo_method"]))
    expect(nodes.data.rows.length).toBe(graph.entities.filter((e) => e.geo).length)
    for (const r of nodes.data.rows) expect(r[f.indexOf("confidence")]).toBeNull()
    expect(edges.data.fields.map((x) => x.name)).toContain("stroke")
  })

  it("EchoPulse is a Kepler source: USGS rows placed from their own coordinates", () => {
    const r = analyzeArtifact({ bytes: new Uint8Array(readFileSync("tests/fixtures/echopulse/usgs_2.5_week.csv")), filename: "usgs_2.5_week.csv", metricColumns: ["mag"] })
    const ds = echoPulseToKeplerDataset(r.events)
    expect(ds.data.rows.length).toBeGreaterThanOrEqual(327)
    const i = ds.data.fields.findIndex((x) => x.name === "geo_method")
    expect(ds.data.rows.every((row) => row[i] === "data-column")).toBe(true)
  })

  it("server store round-trips a graph", async () => {
    const { graph } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "fixture.json" }])
    saveGraph(graph)
    expect(listGraphs().some((g) => g.graphId === graph.graphId)).toBe(true)
    expect(loadGraph(graph.graphId)?.entities.length).toBe(graph.entities.length)
    expect(loadGraph("../../etc/passwd")).toBeNull()
  })

  it("IndexedDB cache (fake-indexeddb): cache, read back, re-link across graphs, map state", async () => {
    const db = await openKeplerCache()
    const { graph: g1 } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "a.json" }])
    const { graph: g2 } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "b.json" }])
    await cacheGraph(db, g1)
    await cacheGraph(db, g2)
    const back = await readCachedGraph(db, g1.graphId)
    expect(back?.entities.length).toBe(g1.entities.length)
    expect((await graphsContaining(db, "organization:sandia-national-laboratories")).sort()).toEqual([g1.graphId, g2.graphId].sort())
    await setMapState(db, "focus", { lat: 35, lng: -106 })
    expect(await getMapState(db, "focus")).toEqual({ lat: 35, lng: -106 })
    db.close()
  })

  it("hand-off to AXIOS creates a local-only job with the graph as a hashed artifact; no model → failed with reason", async () => {
    const { graph } = await buildEntityGraph([{ bytes: enc(SUBJECT_DOC), filename: "fixture.json" }])
    const { job, sha256 } = handOffForAnalysis(graph, "AXIOS")
    expect(job.privacy).toBe("local-only")
    expect(job.type).toBe("kepler.entity-analysis.axios")
    expect(job.inputs[0].sha256).toBe(sha256)
    const done = await runEntityAnalysisJob(job.id, { tags: async () => null })
    expect(done.status).toBe("failed")
    expect(done.error).toMatch(/model_unavailable/)
    expect(getFabricJob(job.id)?.status).toBe("failed")
  })
})
