import { describe, it, expect } from "vitest"
import { extractRules, normalizePatent } from "@/lib/kepler-engine/extract-rules"
import { geocodeName, loadGazetteer } from "@/lib/kepler-engine/geocode"
import { canonicalKey, entityId, mergeMentions } from "@/lib/kepler-engine/normalize"
import { parseLlmEntities, chooseTextModel, extractWithLocalModel } from "@/lib/kepler-engine/extract-llm"
import type { DatasetRecord } from "@/lib/kepler-engine/types"

const rec = (text: string, extra: Record<string, string> = {}, id = 1): DatasetRecord => ({ recordId: id, fields: { text, ...extra }, text, coords: null, citation: { kind: "document", id: "TEST FIXTURE", date: "2024-10-13" } })
const names = (ms: { type: string; surface: string }[], t: string) => ms.filter((m) => m.type === t).map((m) => m.surface)

describe("rule extraction (TEST FIXTURE text)", () => {
  it("patents in several written forms normalize to one key", () => {
    expect(normalizePatent("US 5,981,795")).toBe("US5981795")
    const m = extractRules(rec("See US 5,981,795 and Patent No. 6,986,874 plus US20060145019A1."))
    expect(names(m, "patent").sort()).toEqual(["US20060145019A1", "US5981795", "US6986874"])
    expect(m.every((x) => x.evidenceClass === "DOCUMENTED")).toBe(true)
  })
  it("organizations from lexicon, suffix rule and acronyms (expanded)", () => {
    const m = extractRules(rec("Lockheed Martin Corporation and DARPA funded Quantum Optics LLC; SNL reviewed it."))
    const orgs = names(m, "organization")
    expect(orgs).toContain("Lockheed Martin Corporation")
    expect(orgs).toContain("Defense Advanced Research Projects Agency")
    expect(orgs).toContain("Quantum Optics LLC")
    expect(orgs).toContain("Sandia National Laboratories")
  })
  it("'General Atomics' is an organization, never a person", () => {
    const m = extractRules(rec("General Atomics Aeronautical Systems builds drones. Dr. Harold Puthoff spoke."))
    expect(names(m, "person")).toEqual(["Harold Puthoff"])
    expect(names(m, "organization")).toContain("General Atomics")
    expect(names(m, "technology")).toContain("drone")
  })
  it("programs: named ones kept, generic phrases dropped", () => {
    const m = extractRules(rec("Project Aurora and the Zodiac Program, not Project Management or Project Overview."))
    expect(names(m, "program").sort()).toEqual(["Project Aurora", "Zodiac Program"])
  })
  it("locations: qualified city, country (no point), stop-worded bare names ignored", () => {
    const m = extractRules(rec("Offices in Los Alamos, NM and the Cayman Islands; a Mobile app."))
    const locs = m.filter((x) => x.type === "location")
    expect(locs.map((l) => l.surface)).toEqual(expect.arrayContaining(["Los Alamos, NM", "Cayman Islands"]))
    expect(locs.find((l) => l.surface === "Cayman Islands")?.attributes?.scope).toBe("country")
    expect(locs.some((l) => l.surface === "Mobile")).toBe(false)
  })
  it("row evidence_class column overrides the default", () => {
    const m = extractRules(rec("niobium", { evidence_class: "HYPOTHESIS" }))
    expect(m[0].evidenceClass).toBe("HYPOTHESIS")
  })
})

describe("offline gazetteer geocoding (GeoNames subset)", () => {
  const g = loadGazetteer()
  it("qualified name resolves to the GeoNames point", () => {
    const r = geocodeName("Los Alamos, NM", g)!
    expect(r.geonameId).toBe("5476825")
    expect(r.method).toBe("gazetteer-qualified")
    expect(r.lat).toBeCloseTo(35.888, 2)
  })
  it("ambiguous bare name is flagged INFERRED with its candidate count", () => {
    const r = geocodeName("Arlington", g)!
    expect(r.method).toBe("gazetteer-ambiguous-max-population")
    expect(r.evidenceClass).toBe("INFERRED")
    expect(r.candidates).toBeGreaterThan(1)
  })
  it("countries, states and unknown names get no invented point", () => {
    expect(geocodeName("Cayman Islands", g)).toBeNull()
    expect(geocodeName("New Mexico", g)).toBeNull()
    expect(geocodeName("Zzyzx Nowhereville", g)).toBeNull()
  })
})

describe("normalization / dedupe", () => {
  it("suffixes and aliases collapse to one deterministic id", () => {
    expect(canonicalKey("organization", "Lockheed Martin Corporation")).toBe("lockheed martin")
    expect(canonicalKey("organization", "Honeywell International Inc.")).toBe("honeywell")
    expect(entityId("organization", "lockheed martin")).toBe("organization:lockheed-martin")
    const r1 = rec("Lockheed Martin Corporation", {}, 1)
    const r2 = rec("Lockheed Martin", {}, 2)
    const map = mergeMentions("ds", [
      { record: r1, mentions: extractRules(r1) },
      { record: r2, mentions: extractRules(r2) },
    ])
    const e = map.get("organization:lockheed-martin")!
    expect(e.mentions).toHaveLength(2)
    expect(e.aliases.length).toBe(1)
    expect(e.evidenceClass).toBe("DOCUMENTED")
  })
})

describe("local-model extraction guard", () => {
  it("parses model JSON and picks a text model (skips vision/embedding tags)", () => {
    expect(parseLlmEntities('noise {"entities":[{"name":"Boeing","type":"organization"},{"name":"x","type":"bogus"}]}')).toEqual([{ name: "Boeing", type: "organization" }])
    expect(chooseTextModel(["moondream2:latest", "nomic-embed-text:latest", "qwen2.5:0.5b"], undefined)).toBe("qwen2.5:0.5b")
  })
  it("drops ungrounded names (test double model)", async () => {
    const r = await extractWithLocalModel([rec("Boeing met NASA.")], {
      tags: async () => ["qwen2.5:0.5b"],
      chat: async () => ({ ok: true, text: '{"entities":[{"name":"Boeing","type":"organization"},{"name":"Area 51","type":"location"}]}' }),
    })
    expect(r.state).toBe("ok")
    expect(r.groundedKept).toBe(1)
    expect(r.ungroundedDropped).toBe(1)
    const m = r.perRecord.get(1)![0]
    expect(m.method).toBe("llm:ollama:qwen2.5:0.5b")
    expect(m.evidenceClass).toBe("INFERRED")
  })
  it("reports model_unavailable instead of substituting output", async () => {
    const r = await extractWithLocalModel([rec("Boeing")], { tags: async () => null })
    expect(r.state).toBe("model_unavailable")
    expect(r.perRecord.size).toBe(0)
  })
})

describe("entity and edge tables", () => {
  it("an entity-table row is the entity: identifier and alias columns are not mined as text", async () => {
    const { buildEntityGraph } = await import("@/lib/kepler-engine")
    const csv = "entity_id,name,type,aliases,mention_count\ntechnology:quantum-computing,quantum computing,technology,quantum computers,12\n"
    const { graph } = await buildEntityGraph([{ bytes: new TextEncoder().encode(csv), filename: "entities.csv" }])
    expect(graph.entities.map((e) => e.id)).toEqual(["technology:quantum-computing"])
    expect(graph.entities[0].attributes.mention_count).toBe("12")
  })
  it("edge-table rows keep their own evidence class; CORRELATED rows stay candidates", async () => {
    const { buildEntityGraph } = await import("@/lib/kepler-engine")
    const ents = "name,type\nBoeing,organization\nLockheed Martin,organization\n"
    const edges =
      "from_id,from_name,to_id,to_name,relationship,evidence_class,status,supporting_records,method\n" +
      "organization:boeing,Boeing,organization:lockheed-martin,Lockheed Martin,co-mentioned,CORRELATED,candidate,7,same-record-co-occurrence\n"
    const { graph } = await buildEntityGraph([
      { bytes: new TextEncoder().encode(ents), filename: "e.csv" },
      { bytes: new TextEncoder().encode(edges), filename: "r.csv" },
    ])
    expect(graph.relationships).toHaveLength(1)
    expect(graph.relationships[0]).toMatchObject({ type: "co-mentioned", evidenceClass: "CORRELATED", candidate: true, weight: 7 })
  })
})
