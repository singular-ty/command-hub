import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { ingestDataset } from "@/lib/kepler-engine/ingest"

const enc = (s: string) => new TextEncoder().encode(s)

describe("Kepler ingest + validation", () => {
  it("CSV: provenance, record count, coords only from data, out-of-range coords rejected", () => {
    const bytes = new Uint8Array(readFileSync("tests/fixtures/kepler/test-fixture-entities.csv"))
    const r = ingestDataset({ bytes, filename: "test-fixture-entities.csv", operation: "TEST", source: "tests/fixtures" })
    expect(r.validation.ok).toBe(true)
    expect(r.provenance.recordCount).toBe(3)
    expect(r.provenance.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(r.provenance.parserVersion).toMatch(/^kepler-engine-/)
    expect(r.records[0].coords).toEqual({ lat: 35, lon: -106 })
    expect(r.records[1].coords).toBeNull()
    expect(r.records[2].coords).toBeNull()
    expect(r.validation.warnings.join(" ")).toMatch(/record 3: invalid coordinates/)
  })
  it("CSV: duplicate headers are an error; ragged rows a warning; empty is an error", () => {
    expect(ingestDataset({ bytes: enc("a,a\n1,2\n"), filename: "x.csv" }).validation.errors.join()).toMatch(/duplicate/)
    expect(ingestDataset({ bytes: enc("a,b\n1\n"), filename: "x.csv" }).validation.warnings.join()).toMatch(/ragged/)
    expect(ingestDataset({ bytes: enc("a,b\n"), filename: "x.csv" }).validation.ok).toBe(false)
  })
  it("GeoJSON: Point coordinates used, other geometries reported, not placed", () => {
    const gj = { type: "FeatureCollection", features: [
      { type: "Feature", properties: { name: "TEST FIXTURE point" }, geometry: { type: "Point", coordinates: [-106.3, 35.88] } },
      { type: "Feature", properties: { name: "TEST FIXTURE line" }, geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] } },
    ] }
    const r = ingestDataset({ bytes: enc(JSON.stringify(gj)), filename: "t.geojson" })
    expect(r.provenance.format).toBe("geojson")
    expect(r.records[0].coords).toEqual({ lat: 35.88, lon: -106.3 })
    expect(r.records[1].coords).toBeNull()
    expect(r.validation.warnings.join()).toMatch(/LineString geometry not placed/)
  })
  it("JSON: array or { records } with citation columns", () => {
    const r = ingestDataset({ bytes: enc(JSON.stringify({ records: [{ text: "x", source_kind: "vault-conversation", source_id: "abc", source_title: "T", source_date: "2024-10-13" }] })), filename: "s.json" })
    expect(r.records[0].citation).toEqual({ kind: "vault-conversation", id: "abc", title: "T", date: "2024-10-13", sha256: null })
    expect(ingestDataset({ bytes: enc('{"nope":1}'), filename: "s.json" }).validation.ok).toBe(false)
    expect(ingestDataset({ bytes: enc("{bad json"), filename: "s.json" }).validation.errors.join()).toMatch(/parse error/)
  })
})
