/**
 * Telemetry ingest (CSV or JSON array of objects). Detects a timestamp column,
 * numeric metric columns, and latitude/longitude columns. Location is used only
 * when those columns exist in the data — never inferred.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { parseCsv } from "./csv"

export interface TelemetryTable {
  columns: string[]
  rows: Record<string, string>[]
  timestampColumn: string | null
  latColumn: string | null
  lonColumn: string | null
  sourceColumn: string | null
  numericColumns: string[]
  timestamps: (string | null)[]
  warnings: string[]
}

const TS_NAMES = ["timestamp", "time", "datetime", "date", "ts", "created_at", "observed_at"]
const LAT_NAMES = ["latitude", "lat"]
const LON_NAMES = ["longitude", "lon", "lng", "long"]
const SRC_NAMES = ["source", "source_id", "sourceid", "node", "node_id", "nodeid", "device", "sensor", "id", "net"]

function pick(cols: string[], names: string[]): string | null {
  const lower = cols.map((c) => c.toLowerCase())
  for (const n of names) {
    const i = lower.indexOf(n)
    if (i >= 0) return cols[i]
  }
  return null
}

export function normalizeTimestamp(v: unknown): string | null {
  if (v == null || v === "") return null
  if (typeof v === "number" || /^\d{9,13}(\.\d+)?$/.test(String(v))) {
    const n = Number(v)
    const ms = n > 1e11 ? n : n * 1000
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export function parseTelemetry(text: string, kind: "csv" | "json"): TelemetryTable {
  const warnings: string[] = []
  let columns: string[] = []
  let rows: Record<string, string>[] = []
  if (kind === "csv") {
    const t = parseCsv(text)
    columns = t.header
    if (t.ragged.length) warnings.push(`${t.ragged.length} ragged rows (field count != header)`)
    rows = t.rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? ""])))
  } else {
    const parsed = JSON.parse(text) as unknown
    const arr = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as any).records)
        ? (parsed as any).records
        : null
    if (!arr) throw new Error("telemetry JSON must be an array of objects or { records: [...] }")
    const colSet = new Set<string>()
    for (const r of arr) if (r && typeof r === "object") Object.keys(r).forEach((k) => colSet.add(k))
    columns = [...colSet]
    rows = arr
      .filter((r: unknown) => r && typeof r === "object")
      .map((r: Record<string, unknown>) => Object.fromEntries(columns.map((c) => [c, r[c] == null ? "" : typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c])])))
  }
  const timestampColumn = pick(columns, TS_NAMES)
  const latColumn = pick(columns, LAT_NAMES)
  const lonColumn = pick(columns, LON_NAMES)
  const sourceColumn = pick(columns, SRC_NAMES)
  const numericColumns = columns.filter((c) => {
    if (c === timestampColumn) return false
    const vals = rows.map((r) => r[c]).filter((v) => v !== "")
    return vals.length > 0 && vals.every((v) => Number.isFinite(Number(v)))
  })
  const timestamps = rows.map((r) => (timestampColumn ? normalizeTimestamp(r[timestampColumn]) : null))
  return { columns, rows, timestampColumn, latColumn, lonColumn, sourceColumn, numericColumns, timestamps, warnings }
}
