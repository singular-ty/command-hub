/**
 * Entity normalization + dedupe. Entity ids are deterministic (`type:canonical-key`)
 * so the same entity from two datasets merges and re-links across sessions.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { key } from "./geocode"
import { normalizePatent, type RawMention } from "./extract-rules"
import { EVIDENCE_RANK, type DatasetRecord, type Entity, type EntityMention, type EntityType, type EvidenceClass } from "./types"

const ORG_SUFFIXES = /\b(the|inc|incorporated|corp|corporation|company|co|llc|ltd|limited|plc|holdings)\b/g

/** Known aliases (canonical key → preferred canonical key). */
export const ALIASES: Record<string, string> = {
  "lockheed martin": "lockheed martin",
  "honeywell international": "honeywell",
  "raytheon technologies": "raytheon",
  "northrop grumman": "northrop grumman",
  "leidos": "leidos",
  "l3harris technologies": "l3harris",
  "palantir technologies": "palantir",
  "dyncorp international": "dyncorp",
  "ryder systems": "ryder systems",
  "battelle memorial institute": "battelle",
  "fluor": "fluor",
  "parsons": "parsons",
  "companhia brasileira de metalurgia e mineracao": "cbmm",
  "dod": "department of defense",
  "doe": "department of energy",
  "skunk works": "lockheed martin skunk works",
  "anti gravity": "antigravity",
  "directed energy weapons": "directed energy",
  "superconductivity": "superconductor",
  "superconducting": "superconductor",
  "metamaterials": "metamaterial",
  "mj 12": "majestic 12",
  "black manta": "tr 3b black manta",
  "tr 3b": "tr 3b black manta",
}

export function canonicalKey(type: EntityType, surface: string): string {
  if (type === "patent") return normalizePatent(surface).toLowerCase()
  let k = key(surface)
  if (type === "organization") k = k.replace(ORG_SUFFIXES, " ").replace(/\s+/g, " ").trim()
  return ALIASES[k] ?? k
}

export function entityId(type: EntityType, canon: string): string {
  return `${type}:${canon.replace(/\s+/g, "-")}`
}

export function strongest(classes: EvidenceClass[]): EvidenceClass {
  return classes.reduce<EvidenceClass>((best, c) => (EVIDENCE_RANK[c] > EVIDENCE_RANK[best] ? c : best), "HYPOTHESIS")
}

export function mergeMentions(
  datasetId: string,
  perRecord: Array<{ record: DatasetRecord; mentions: RawMention[] }>,
  existing: Map<string, Entity> = new Map(),
): Map<string, Entity> {
  const surfaces = new Map<string, Map<string, number>>()
  for (const { record, mentions } of perRecord) {
    const seen = new Set<string>()
    for (const m of mentions) {
      if (!m.surface || m.surface.length < 2) continue
      const canon = canonicalKey(m.type, m.surface)
      if (!canon) continue
      const id = entityId(m.type, canon)
      const dedupeKey = `${id}|${m.method}|${m.field}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      const mention: EntityMention = {
        datasetId,
        recordId: record.recordId,
        field: m.field,
        surface: m.surface,
        method: m.method,
        evidenceClass: m.evidenceClass,
        confidence: null,
        citation: record.citation,
      }
      let e = existing.get(id)
      if (!e) {
        e = { id, type: m.type, name: m.surface, canonicalKey: canon, aliases: [], mentions: [], geo: null, evidenceClass: m.evidenceClass, attributes: {} }
        existing.set(id, e)
      }
      e.mentions.push(mention)
      if (m.attributes) for (const [k, v] of Object.entries(m.attributes)) if (!e.attributes[k]) e.attributes[k] = v
      const s = surfaces.get(id) ?? new Map<string, number>()
      s.set(m.surface, (s.get(m.surface) ?? 0) + 1)
      surfaces.set(id, s)
    }
  }
  for (const [id, s] of surfaces) {
    const e = existing.get(id)!
    const ranked = [...s.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    // a dataset-column name wins over text matches
    const colName = e.mentions.find((m) => m.method === "dataset-column")?.surface
    e.name = colName ?? ranked[0][0]
    e.aliases = [...new Set([...e.aliases, ...ranked.map(([n]) => n)])].filter((n) => n !== e.name)
    e.evidenceClass = strongest(e.mentions.map((m) => m.evidenceClass))
  }
  return existing
}
