/**
 * Rule-based entity extraction. Every mention records the rule that produced it.
 * Mentions inherit the record's evidence class (DOCUMENTED for text stated in a source;
 * a dataset may override per row with an `evidence_class` column).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { ACRONYMS, BARE_CITY_MIN_POPULATION, LOCATION_STOPWORDS, ORG_LEXICON, PERSON_TITLES, PROGRAM_PATTERN, PROGRAM_STOPWORDS, TECH_LEXICON } from "./lexicon"
import { key, loadGazetteer, type Gazetteer } from "./geocode"
import type { DatasetRecord, EntityType, EvidenceClass, ExtractionMethod } from "./types"
import { EVIDENCE_CLASSES } from "../echopulse/types"

export interface RawMention {
  type: EntityType
  surface: string
  method: ExtractionMethod
  field: string | null
  evidenceClass: EvidenceClass
  attributes?: Record<string, string>
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function lexRegex(words: string[], flags: string, plural = false): RegExp {
  const sorted = [...words].sort((a, b) => b.length - a.length).map(esc)
  return new RegExp(`(?<![A-Za-z0-9])(${sorted.join("|")})${plural ? "(?:s|es)?" : ""}(?![A-Za-z0-9])`, flags)
}

const ORG_RE = lexRegex(ORG_LEXICON, "g")
const ACR_RE = lexRegex(Object.keys(ACRONYMS), "g")
const TECH_RE = lexRegex(TECH_LEXICON, "gi", true)
const ORG_SUFFIX_RE = /\b((?:[A-Z][A-Za-z&'-]+\s){1,4}(?:Corporation|Corp\.|Incorporated|Inc\.|LLC|Ltd\.?|Laboratories|Laboratory|Institute|University|Agency|Holdings|Consortium|Foundation))(?=[\s,.;:)]|$)/g
const PATENT_US_RE = /\bUS\s?(?:\d{4}\/?\d{7}\s?A\d|\d{11}A\d|\d{1,2},?\d{3},?\d{3}(?:\s?[AB]\d)?)\b/g
const PATENT_NO_RE = /\bPatent\s+(?:No\.?\s*)?#?\s*(\d{1,2},?\d{3},?\d{3})\b/gi
const NAME_TOKEN = "(?:Mc|Mac|O')?[A-Z][a-z]+(?:[A-Z][a-z]+)?"
const PERSON_TITLE_RE = new RegExp(`\\b(?:${PERSON_TITLES.map(esc).join("|")})[ \\t]+((?:${NAME_TOKEN}|[A-Z]\\.)(?:[ \\t]+(?:${NAME_TOKEN}|[A-Z]\\.)){0,2}[ \\t]+${NAME_TOKEN}(?:-${NAME_TOKEN})?)`, "g")
const QUALIFIED_PLACE_RE = /\b([A-Z][a-z]+(?:\s[A-Z][a-z]+){0,2}),\s*([A-Z]{2}|[A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\b/g
const CAPWORDS_RE = /\b([A-Z][a-z]+(?:\s[A-Z][a-z]+){0,2})\b/g

export function normalizePatent(s: string): string {
  return s.replace(/[\s,/]/g, "").replace(/^(\d)/, "US$1").toUpperCase()
}

export function rowEvidence(rec: DatasetRecord, fallback: EvidenceClass): EvidenceClass {
  const v = (rec.fields.evidence_class ?? rec.fields.evidenceClass ?? "").toUpperCase()
  return (EVIDENCE_CLASSES as string[]).includes(v) ? (v as EvidenceClass) : fallback
}

/** Entity-table rows: a `name` + `type` column means the row itself is an entity. */
export function entityFromColumns(rec: DatasetRecord, evidence: EvidenceClass): RawMention | null {
  const name = rec.fields.name ?? rec.fields.entity ?? rec.fields.Name
  const type = (rec.fields.type ?? rec.fields.entity_type ?? rec.fields.Type ?? "").toLowerCase()
  const map: Record<string, EntityType> = {
    person: "person", people: "person", organization: "organization", org: "organization", company: "organization", agency: "organization",
    location: "location", place: "location", site: "location", patent: "patent", technology: "technology", tech: "technology",
    program: "program", project: "program", signal: "signal", event: "event",
  }
  if (!name || !map[type]) return null
  const attrs: Record<string, string> = {}
  for (const k of ["description", "notes", "claim_status", "role", "date", "scope", "aliases", "mention_count", "source_count", "source_kinds", "first_cited", "last_cited", "geo_method", "geonameid"])
    if (rec.fields[k]) attrs[k] = rec.fields[k]
  return { type: map[type], surface: name.trim(), method: "dataset-column", field: "name", evidenceClass: evidence, attributes: attrs }
}

export function extractRules(rec: DatasetRecord, opts: { evidence?: EvidenceClass; gazetteer?: Gazetteer } = {}): RawMention[] {
  const evidence = rowEvidence(rec, opts.evidence ?? "DOCUMENTED")
  const g = opts.gazetteer ?? loadGazetteer()
  const out: RawMention[] = []
  // edge-table rows are relationships, not text to mine
  if (rec.fields.from_id && rec.fields.to_id) return out
  const col = entityFromColumns(rec, evidence)
  if (col) out.push(col)
  // an entity-table row is the entity itself; only its free-text columns are mined for further mentions
  const textFields = col ? new Set(["description", "notes", "summary", "text"]) : null
  const skip = new Set(["name", "type", "evidence_class", "claim_status", "source_kind", "source_id", "source_title", "source_date", "source_sha256", "conversation_id", "url", "sha256"])
  for (const [field, value] of Object.entries(rec.fields)) {
    if (!value || skip.has(field) || !Number.isNaN(Number(value))) continue
    if (textFields && !textFields.has(field)) continue
    const add = (type: EntityType, surface: string, method: ExtractionMethod, attributes?: Record<string, string>) =>
      out.push({ type, surface: surface.trim(), method, field, evidenceClass: evidence, attributes })
    const pats = new Set<string>()
    for (const m of value.matchAll(PATENT_US_RE)) pats.add(normalizePatent(m[0]))
    for (const m of value.matchAll(PATENT_NO_RE)) pats.add(normalizePatent(m[1]))
    for (const p of pats) add("patent", p, "rules:patent-number")
    const orgSpans: Array<[number, number]> = []
    for (const m of value.matchAll(ORG_RE)) {
      add("organization", m[1], "rules:org-lexicon")
      orgSpans.push([m.index!, m.index! + m[1].length])
    }
    for (const m of value.matchAll(ORG_SUFFIX_RE)) {
      const s = m.index!
      if (orgSpans.some(([a, b]) => s >= a && s < b)) continue
      add("organization", m[1], "rules:org-suffix")
    }
    for (const m of value.matchAll(ACR_RE)) add("organization", ACRONYMS[m[1]], "rules:acronym-lexicon", { acronym: m[1] })
    for (const m of value.matchAll(TECH_RE)) add("technology", m[1].toLowerCase(), "rules:technology-lexicon")
    for (const m of value.matchAll(PROGRAM_PATTERN)) {
      const words = m[0].split(/[ \t]+/).map((w) => w.toLowerCase())
      if (words.some((w, i) => i > 0 && PROGRAM_STOPWORDS.has(w)) || PROGRAM_STOPWORDS.has(words[0])) continue
      add("program", m[0], "rules:program-pattern")
    }
    for (const m of value.matchAll(PERSON_TITLE_RE)) add("person", m[1], "rules:person-title")
    const placeSpans: Array<[number, number]> = []
    for (const m of value.matchAll(QUALIFIED_PLACE_RE)) {
      const qual = key(m[2])
      if ((g.usStates.has(qual) || g.countries.has(qual)) && g.byName.has(key(m[1]))) {
        add("location", `${m[1]}, ${m[2]}`, "rules:location-qualified")
        placeSpans.push([m.index!, m.index! + m[0].length])
      }
    }
    for (const m of value.matchAll(CAPWORDS_RE)) {
      const s = m.index!
      if (placeSpans.some(([a, b]) => s >= a && s < b)) continue
      const k = key(m[1])
      if (g.countries.has(k) && k.length > 2) {
        add("location", g.countries.get(k)!.name, "rules:country-list", { scope: "country" })
        continue
      }
      if (g.usStates.has(k) && k.length > 2) {
        add("location", m[1], "rules:country-list", { scope: "us-state" })
        continue
      }
      if (LOCATION_STOPWORDS.has(k)) continue
      const places = g.byName.get(k)
      if (places && places.some((p) => p.population >= BARE_CITY_MIN_POPULATION || p.featureCode === "PPLC")) add("location", m[1], "rules:location-gazetteer")
    }
  }
  return out
}
