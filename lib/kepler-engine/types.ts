/**
 * Kepler Intelligence Engine — entity map types.
 * Every entity and edge keeps its source dataset, record, extraction method and evidence class.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { EvidenceClass } from "../echopulse/types"
export type { EvidenceClass }

export const KEPLER_PARSER_VERSION = "kepler-engine-0.1.0"

export type EntityType = "person" | "organization" | "location" | "patent" | "technology" | "program" | "signal" | "event"
export const ENTITY_TYPES: EntityType[] = ["person", "organization", "location", "patent", "technology", "program", "signal", "event"]

/** Strongest first. Used to pick an entity's headline evidence class from its mentions. */
export const EVIDENCE_RANK: Record<EvidenceClass, number> = { OBSERVED: 5, DOCUMENTED: 4, CORRELATED: 3, INFERRED: 2, HYPOTHESIS: 1 }

export interface DatasetProvenance {
  datasetId: string
  filename: string
  sha256: string
  importedAt: string
  source: string | null
  operation: string | null
  parserVersion: string
  recordCount: number
  format: "csv" | "geojson" | "json"
}

export interface SourceCitation {
  kind: "vault-conversation" | "website-page" | "document" | "dataset-row"
  id: string
  title?: string | null
  date?: string | null
  sha256?: string | null
}

export interface DatasetRecord {
  /** 1-based row (CSV) / feature / array index */
  recordId: number
  fields: Record<string, string>
  /** text used for extraction (concatenated text fields) */
  text: string
  coords: { lat: number; lon: number } | null
  citation: SourceCitation | null
}

export type ExtractionMethod =
  | "dataset-column"
  | "rules:patent-number"
  | "rules:org-lexicon"
  | "rules:org-suffix"
  | "rules:acronym-lexicon"
  | "rules:location-gazetteer"
  | "rules:location-qualified"
  | "rules:country-list"
  | "rules:technology-lexicon"
  | "rules:program-pattern"
  | "rules:person-title"
  | "rules:person-lexicon"
  | `llm:ollama:${string}`

export interface EntityMention {
  datasetId: string
  recordId: number
  field: string | null
  surface: string
  method: ExtractionMethod
  evidenceClass: EvidenceClass
  /** only set when a method computes one; rules and LLM extraction leave it null */
  confidence: number | null
  citation: SourceCitation | null
}

export interface GeoRef {
  lat: number
  lon: number
  method: "data-coordinates" | "gazetteer-qualified" | "gazetteer-unique" | "gazetteer-ambiguous-max-population"
  geonameId: string | null
  candidates: number
  /** a coordinate taken from a gazetteer is a lookup, not an observation */
  evidenceClass: EvidenceClass
}

export interface Entity {
  id: string
  type: EntityType
  name: string
  canonicalKey: string
  aliases: string[]
  mentions: EntityMention[]
  geo: GeoRef | null
  evidenceClass: EvidenceClass
  attributes: Record<string, string>
}

export interface Relationship {
  id: string
  from: string
  to: string
  type: "co-mentioned" | "mentions" | "documented-relation"
  label: string | null
  evidenceClass: EvidenceClass
  method: string
  /** number of supporting records */
  weight: number
  candidate: boolean
  records: Array<{ datasetId: string; recordId: number }>
}

export interface ValidationReport {
  ok: boolean
  errors: string[]
  warnings: string[]
}

export interface EntityGraph {
  graphId: string
  createdAt: string
  datasets: DatasetProvenance[]
  entities: Entity[]
  relationships: Relationship[]
  validation: ValidationReport
  extraction: { rules: boolean; llm: { attempted: boolean; model: string | null; state: string; groundedKept: number; ungroundedDropped: number } }
}
