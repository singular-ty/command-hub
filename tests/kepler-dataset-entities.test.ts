import { describe, expect, it } from "vitest"
import { entitiesFromKeplerRows, entitiesFromStoredDatasets } from "@/lib/kepler/dataset-entities"

describe("kepler stored dataset entities", () => {
  it("maps toKeplerDataset rows back to entities with validation", () => {
    const rows = [
      ["Lab A", "location", 40.7, -74.0, 0.8, JSON.stringify({ severity: "low" }), "upload.csv"],
      ["Bad", "alien", 200, "x", null, "{not json", ""],
      "garbage",
    ]
    const e = entitiesFromKeplerRows(rows, "ds1", "fallback.csv")
    expect(e).toHaveLength(2)
    expect(e[0]).toMatchObject({ id: "ds1_entity_0", name: "Lab A", type: "location", latitude: 40.7, longitude: -74, confidence: 0.8, source: "upload.csv" })
    expect(e[0].metadata).toEqual({ severity: "low" })
    expect(e[1]).toMatchObject({ type: "unknown", latitude: undefined, longitude: undefined, confidence: 0, source: "fallback.csv" })
    expect(e[1].metadata).toEqual({})
  })
  it("empty vault means no entities (no bundled sample)", () => {
    expect(entitiesFromStoredDatasets([])).toEqual([])
    expect(entitiesFromStoredDatasets(undefined)).toEqual([])
    const stored = [{ id: "d", name: "f.geojson", data: { data: { rows: [["P", "person", 1, 2, 0.5, "{}", "f.geojson"]] } } }]
    expect(entitiesFromStoredDatasets(stored)[0].name).toBe("P")
  })
})
