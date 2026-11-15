/**
 * Kepler Intelligence Engine pipeline:
 * dataset → validation → rule (+ optional local-model) extraction → normalization/dedupe
 * → relationships → geocode (data coordinates or offline gazetteer only) → graph.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { randomUUID } from "node:crypto"
import { ingestDataset, type IngestInput, type IngestResult } from "./ingest"
import { extractRules, rowEvidence, type RawMention } from "./extract-rules"
import { extractWithLocalModel, type ChatFn, type TagsFn } from "./extract-llm"
import { mergeMentions } from "./normalize"
import { buildRelationships } from "./relationships"
import { geocodeName, loadGazetteer } from "./geocode"
import type { Entity, EntityGraph, EvidenceClass } from "./types"

export interface BuildOptions {
  /** default evidence for text stated in the source (rows may override with evidence_class) */
  evidence?: EvidenceClass
  llm?: boolean | { chat?: ChatFn; tags?: TagsFn; maxRecords?: number }
  now?: () => Date
}

export async function buildEntityGraph(inputs: IngestInput[], opts: BuildOptions = {}): Promise<{ graph: EntityGraph; ingests: IngestResult[] }> {
  const now = opts.now ?? (() => new Date())
  const g = loadGazetteer()
  const entities = new Map<string, Entity>()
  const ingests: IngestResult[] = []
  const errors: string[] = []
  const warnings: string[] = []
  const llmInfo = { attempted: false, model: null as string | null, state: "skipped", groundedKept: 0, ungroundedDropped: 0 }
  const relationships = []
  for (const input of inputs) {
    const ing = ingestDataset({ ...input, now })
    ingests.push(ing)
    errors.push(...ing.validation.errors.map((e) => `${ing.provenance.filename}: ${e}`))
    warnings.push(...ing.validation.warnings.map((w) => `${ing.provenance.filename}: ${w}`))
    if (!ing.validation.ok) continue
    const per: Array<{ record: (typeof ing.records)[number]; mentions: RawMention[] }> = ing.records.map((record) => ({
      record,
      mentions: extractRules(record, { evidence: opts.evidence, gazetteer: g }),
    }))
    if (opts.llm) {
      const lo = typeof opts.llm === "object" ? opts.llm : {}
      const r = await extractWithLocalModel(ing.records, lo)
      llmInfo.attempted = true
      llmInfo.model = r.model
      llmInfo.state = r.state
      llmInfo.groundedKept += r.groundedKept
      llmInfo.ungroundedDropped += r.ungroundedDropped
      for (const p of per) p.mentions.push(...(r.perRecord.get(p.record.recordId) ?? []))
    }
    mergeMentions(ing.provenance.datasetId, per, entities)
    // geocode: record coordinates attach to the row's own location entity; otherwise gazetteer
    for (const { record, mentions } of per) {
      if (!record.coords) continue
      const col = mentions.find((m) => m.method === "dataset-column")
      if (!col) continue
      const e = [...entities.values()].find((x) => x.mentions.some((m) => m.datasetId === ing.provenance.datasetId && m.recordId === record.recordId && m.method === "dataset-column"))
      if (e && !e.geo) e.geo = { lat: record.coords.lat, lon: record.coords.lon, method: "data-coordinates", geonameId: null, candidates: 1, evidenceClass: rowEvidence(record, opts.evidence ?? "DOCUMENTED") }
    }
    relationships.push(...buildRelationships(ing.provenance.datasetId, ing.records, entities))
  }
  for (const e of entities.values()) {
    if (e.type !== "location" || e.geo) continue
    if (e.attributes.scope === "country" || e.attributes.scope === "us-state") continue
    const hit = geocodeName(e.name, g)
    if (hit) {
      const { matched, ...geo } = hit
      e.geo = geo
      e.attributes.gazetteerMatch = matched
    }
  }
  // merge duplicate edges across datasets
  const merged = new Map<string, (typeof relationships)[number]>()
  for (const r of relationships) {
    const m = merged.get(r.id)
    if (!m) merged.set(r.id, { ...r, records: [...r.records] })
    else {
      m.records.push(...r.records)
      m.weight += r.weight
    }
  }
  const graph: EntityGraph = {
    graphId: `kg-${randomUUID()}`,
    createdAt: now().toISOString(),
    datasets: ingests.map((i) => i.provenance),
    entities: [...entities.values()].sort((a, b) => b.mentions.length - a.mentions.length || a.id.localeCompare(b.id)),
    relationships: [...merged.values()].sort((a, b) => b.weight - a.weight),
    validation: { ok: errors.length === 0, errors, warnings },
    extraction: { rules: true, llm: llmInfo },
  }
  return { graph, ingests }
}
