/**
 * Dataset ingest + validation for CSV / GeoJSON / JSON.
 * Coordinates are accepted only from the data itself and must be in range.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, randomUUID } from "node:crypto"
import { parseCsv } from "../echopulse/ingest/csv"
import { KEPLER_PARSER_VERSION, type DatasetProvenance, type DatasetRecord, type SourceCitation, type ValidationReport } from "./types"

export interface IngestInput {
  bytes: Uint8Array
  filename: string
  source?: string | null
  operation?: string | null
  format?: "csv" | "geojson" | "json"
  datasetId?: string
  now?: () => Date
}

export interface IngestResult {
  provenance: DatasetProvenance
  records: DatasetRecord[]
  columns: string[]
  validation: ValidationReport
}

const LAT = ["latitude", "lat"]
const LON = ["longitude", "lon", "lng", "long"]
const CITE_ID = ["source_id", "conversation_id", "citation_id"]

function findCol(cols: string[], names: string[]): string | null {
  const lower = cols.map((c) => c.toLowerCase())
  for (const n of names) {
    const i = lower.indexOf(n)
    if (i >= 0) return cols[i]
  }
  return null
}

function coordsFrom(fields: Record<string, string>, latCol: string | null, lonCol: string | null, warnings: string[], recordId: number) {
  if (!latCol || !lonCol) return null
  const a = fields[latCol]
  const b = fields[lonCol]
  if (a === "" || b === "" || a == null || b == null) return null
  const lat = Number(a)
  const lon = Number(b)
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    warnings.push(`record ${recordId}: invalid coordinates (${a}, ${b}) ignored`)
    return null
  }
  return { lat, lon }
}

function citationFrom(fields: Record<string, string>): SourceCitation | null {
  const idCol = Object.keys(fields).find((k) => CITE_ID.includes(k.toLowerCase()))
  if (!idCol || !fields[idCol]) return null
  const kind = (fields.source_kind as SourceCitation["kind"]) || "document"
  return { kind, id: fields[idCol], title: fields.source_title || null, date: fields.source_date || null, sha256: fields.source_sha256 || null }
}

function textOf(fields: Record<string, string>, skip: Set<string>): string {
  return Object.entries(fields)
    .filter(([k, v]) => !skip.has(k) && v && Number.isNaN(Number(v)))
    .map(([, v]) => v)
    .join("\n")
}

export function detectFormat(filename: string, text: string): "csv" | "geojson" | "json" {
  const f = filename.toLowerCase()
  if (f.endsWith(".csv")) return "csv"
  if (f.endsWith(".geojson")) return "geojson"
  const t = text.trimStart()
  if (t.startsWith("{") && /"type"\s*:\s*"FeatureCollection"/.test(t.slice(0, 2000))) return "geojson"
  if (t.startsWith("{") || t.startsWith("[")) return "json"
  return "csv"
}

export function ingestDataset(input: IngestInput): IngestResult {
  const now = input.now ?? (() => new Date())
  const text = new TextDecoder().decode(input.bytes)
  const format = input.format ?? detectFormat(input.filename, text)
  const errors: string[] = []
  const warnings: string[] = []
  let records: DatasetRecord[] = []
  let columns: string[] = []
  const skipText = new Set<string>()

  try {
    if (format === "csv") {
      const t = parseCsv(text)
      columns = t.header
      if (!columns.length || columns.every((c) => !c)) errors.push("CSV has no header row")
      const dup = columns.filter((c, i) => columns.indexOf(c) !== i)
      if (dup.length) errors.push(`duplicate column names: ${[...new Set(dup)].join(", ")}`)
      if (t.ragged.length) warnings.push(`${t.ragged.length} ragged rows (field count differs from header): ${t.ragged.slice(0, 10).join(", ")}`)
      const latCol = findCol(columns, LAT)
      const lonCol = findCol(columns, LON)
      if (latCol) skipText.add(latCol)
      if (lonCol) skipText.add(lonCol)
      records = t.rows.map((r, i) => {
        const fields = Object.fromEntries(columns.map((c, j) => [c, (r[j] ?? "").trim()]))
        return { recordId: i + 1, fields, text: textOf(fields, skipText), coords: coordsFrom(fields, latCol, lonCol, warnings, i + 1), citation: citationFrom(fields) }
      })
    } else if (format === "geojson") {
      const gj = JSON.parse(text) as any
      if (gj?.type !== "FeatureCollection" || !Array.isArray(gj.features)) errors.push("GeoJSON must be a FeatureCollection")
      else {
        const colSet = new Set<string>()
        records = gj.features.map((f: any, i: number) => {
          const props: Record<string, string> = {}
          for (const [k, v] of Object.entries(f?.properties ?? {})) {
            props[k] = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)
            colSet.add(k)
          }
          let coords: DatasetRecord["coords"] = null
          if (f?.geometry?.type === "Point" && Array.isArray(f.geometry.coordinates)) {
            const [lon, lat] = f.geometry.coordinates.map(Number)
            if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) coords = { lat, lon }
            else warnings.push(`feature ${i + 1}: invalid Point coordinates ignored`)
          } else if (f?.geometry) warnings.push(`feature ${i + 1}: ${f.geometry.type} geometry not placed (points only)`)
          return { recordId: i + 1, fields: props, text: textOf(props, skipText), coords, citation: citationFrom(props) }
        })
        columns = [...colSet]
      }
    } else {
      const parsed = JSON.parse(text) as any
      const arr: unknown[] | null = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.records) ? parsed.records : null
      if (!arr) errors.push("JSON must be an array of objects or { records: [...] }")
      else {
        const colSet = new Set<string>()
        arr.forEach((o) => o && typeof o === "object" && Object.keys(o).forEach((k) => colSet.add(k)))
        columns = [...colSet]
        const latCol = findCol(columns, LAT)
        const lonCol = findCol(columns, LON)
        if (latCol) skipText.add(latCol)
        if (lonCol) skipText.add(lonCol)
        records = arr.map((o: any, i) => {
          const fields: Record<string, string> = {}
          if (!o || typeof o !== "object") warnings.push(`record ${i + 1}: not an object`)
          else for (const c of columns) fields[c] = o[c] == null ? "" : typeof o[c] === "object" ? JSON.stringify(o[c]) : String(o[c])
          return { recordId: i + 1, fields, text: textOf(fields, skipText), coords: coordsFrom(fields, latCol, lonCol, warnings, i + 1), citation: citationFrom(fields) }
        })
      }
    }
  } catch (e) {
    errors.push(`parse error: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (!errors.length && records.length === 0) errors.push("dataset has no records")

  const provenance: DatasetProvenance = {
    datasetId: input.datasetId ?? `ds-${randomUUID()}`,
    filename: input.filename,
    sha256: createHash("sha256").update(input.bytes).digest("hex"),
    importedAt: now().toISOString(),
    source: input.source ?? null,
    operation: input.operation ?? null,
    parserVersion: KEPLER_PARSER_VERSION,
    recordCount: records.length,
    format,
  }
  return { provenance, records, columns, validation: { ok: errors.length === 0, errors, warnings } }
}
