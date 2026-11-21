/**
 * Relationship edges + Heimdall correlation.
 *   documented-relation — a row states source/target/relationship explicitly (DOCUMENTED)
 *   mentions            — a record whose `subject` is entity A mentions entity B (DOCUMENTED: stated on A's page)
 *   co-mentioned        — A and B appear in the same record(s); computed, so CORRELATED and a candidate only
 * Heimdall correlation reports aliases, repeated locations and temporal overlap; it proposes
 * candidates, it never upgrades them to facts.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { canonicalKey, entityId } from "./normalize"
import { rowEvidence } from "./extract-rules"
import type { DatasetRecord, Entity, EntityType, Relationship } from "./types"

export function buildRelationships(datasetId: string, records: DatasetRecord[], entities: Map<string, Entity>, opts: { maxPerRecord?: number } = {}): Relationship[] {
  const maxPer = opts.maxPerRecord ?? 40
  const byRecord = new Map<number, string[]>()
  for (const e of entities.values()) {
    for (const m of e.mentions) {
      if (m.datasetId !== datasetId) continue
      const list = byRecord.get(m.recordId) ?? []
      if (!list.includes(e.id)) list.push(e.id)
      byRecord.set(m.recordId, list)
    }
  }
  const edges = new Map<string, Relationship>()
  const bump = (from: string, to: string, type: Relationship["type"], label: string | null, ev: Relationship["evidenceClass"], method: string, candidate: boolean, recordId: number) => {
    const [a, b] = type === "co-mentioned" ? [from, to].sort() : [from, to]
    if (a === b) return
    const id = `${type}:${a}->${b}${label ? `:${label}` : ""}`
    const r = edges.get(id) ?? { id, from: a, to: b, type, label, evidenceClass: ev, method, weight: 0, candidate, records: [] }
    if (!r.records.some((x) => x.recordId === recordId && x.datasetId === datasetId)) {
      r.records.push({ datasetId, recordId })
      r.weight++
    }
    edges.set(id, r)
  }
  for (const rec of records) {
    const ids = (byRecord.get(rec.recordId) ?? []).slice(0, maxPer)
    // explicit relation columns
    const src = rec.fields.source_entity ?? rec.fields.from
    const dst = rec.fields.target_entity ?? rec.fields.to
    if (src && dst) {
      const st = (rec.fields.source_type as EntityType) || "organization"
      const tt = (rec.fields.target_type as EntityType) || "organization"
      const a = entityId(st, canonicalKey(st, src))
      const b = entityId(tt, canonicalKey(tt, dst))
      if (entities.has(a) && entities.has(b)) bump(a, b, "documented-relation", rec.fields.relationship || null, "DOCUMENTED", "dataset-columns", false, rec.recordId)
    }
    // edge-table rows that reference entity ids directly (e.g. data/tumbleweed/tumbleweed-relations.csv);
    // the row's own evidence class and candidate status are kept, so CORRELATED stays a candidate
    const fid = rec.fields.from_id
    const tid = rec.fields.to_id
    if (fid && tid && entities.has(fid) && entities.has(tid)) {
      const ev = rowEvidence(rec, "DOCUMENTED")
      const rel = rec.fields.relationship || ""
      const type: Relationship["type"] = rel === "co-mentioned" ? "co-mentioned" : rel === "mentions" ? "mentions" : "documented-relation"
      const candidate = ev === "CORRELATED" || rec.fields.status === "candidate"
      bump(fid, tid, type, type === "documented-relation" ? rel || null : null, ev, rec.fields.method || "dataset-columns", candidate, rec.recordId)
      const n = Number(rec.fields.supporting_records)
      const [a, b] = type === "co-mentioned" ? [fid, tid].sort() : [fid, tid]
      const e = edges.get(`${type}:${a}->${b}${type === "documented-relation" && rel ? `:${rel}` : ""}`)
      if (e && Number.isFinite(n) && n > e.weight) e.weight = n
    }
    const subjectName = rec.fields.subject
    const subjectType = (rec.fields.subject_type as EntityType) || "organization"
    const subj = subjectName ? entityId(subjectType, canonicalKey(subjectType, subjectName)) : null
    for (let i = 0; i < ids.length; i++) {
      if (subj && entities.has(subj) && ids[i] !== subj) bump(subj, ids[i], "mentions", null, "DOCUMENTED", "record-subject", false, rec.recordId)
      for (let j = i + 1; j < ids.length; j++) bump(ids[i], ids[j], "co-mentioned", null, "CORRELATED", "same-record-co-occurrence", true, rec.recordId)
    }
  }
  return [...edges.values()]
}

export interface HeimdallCorrelation {
  aliasGroups: Array<{ entityId: string; name: string; aliases: string[] }>
  repeatedLocations: Array<{ entityId: string; name: string; records: number; datasets: number }>
  temporalOverlap: Array<{ a: string; b: string; overlapStart: string; overlapEnd: string }>
  candidates: Array<{ relationshipId: string; from: string; to: string; weight: number; evidenceClass: string }>
}

function dateRange(e: Entity): [string, string] | null {
  const ds = e.mentions.map((m) => m.citation?.date).filter((d): d is string => Boolean(d)).sort()
  return ds.length ? [ds[0], ds[ds.length - 1]] : null
}

export function heimdallCorrelate(entities: Entity[], relationships: Relationship[], opts: { topCandidates?: number; maxOverlapPairs?: number } = {}): HeimdallCorrelation {
  const aliasGroups = entities.filter((e) => e.aliases.length).map((e) => ({ entityId: e.id, name: e.name, aliases: e.aliases }))
  const repeatedLocations = entities
    .filter((e) => e.type === "location")
    .map((e) => ({ entityId: e.id, name: e.name, records: new Set(e.mentions.map((m) => `${m.datasetId}#${m.recordId}`)).size, datasets: new Set(e.mentions.map((m) => m.datasetId)).size }))
    .filter((x) => x.records > 1)
    .sort((a, b) => b.records - a.records)
  const ranged = entities.map((e) => [e, dateRange(e)] as const).filter((x): x is readonly [Entity, [string, string]] => Boolean(x[1]))
  const temporalOverlap: HeimdallCorrelation["temporalOverlap"] = []
  const linked = new Set(relationships.map((r) => `${r.from}|${r.to}`))
  const max = opts.maxOverlapPairs ?? 200
  outer: for (let i = 0; i < ranged.length; i++) {
    for (let j = i + 1; j < ranged.length; j++) {
      const [ea, ra] = ranged[i]
      const [eb, rb] = ranged[j]
      const s = ra[0] > rb[0] ? ra[0] : rb[0]
      const t = ra[1] < rb[1] ? ra[1] : rb[1]
      if (s <= t && (linked.has(`${ea.id}|${eb.id}`) || linked.has(`${eb.id}|${ea.id}`))) {
        temporalOverlap.push({ a: ea.id, b: eb.id, overlapStart: s, overlapEnd: t })
        if (temporalOverlap.length >= max) break outer
      }
    }
  }
  const candidates = relationships
    .filter((r) => r.candidate)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, opts.topCandidates ?? 50)
    .map((r) => ({ relationshipId: r.id, from: r.from, to: r.to, weight: r.weight, evidenceClass: r.evidenceClass }))
  return { aliasGroups, repeatedLocations, temporalOverlap, candidates }
}
