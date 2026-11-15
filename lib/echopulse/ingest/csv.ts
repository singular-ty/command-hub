/**
 * RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF/LF, embedded newlines).
 * Shared by EchoPulse telemetry ingest and the Kepler Intelligence Engine.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface CsvTable {
  header: string[]
  rows: string[][]
  /** rows whose field count differs from the header (1-based data row numbers) */
  ragged: number[]
}

export function parseCsv(text: string, delimiter = ","): CsvTable {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const records: string[][] = []
  let field = ""
  let row: string[] = []
  let inQuotes = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
      continue
    }
    if (ch === '"' && field === "") inQuotes = true
    else if (ch === delimiter) {
      row.push(field)
      field = ""
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++
      row.push(field)
      field = ""
      if (!(row.length === 1 && row[0] === "")) records.push(row)
      row = []
    } else field += ch
  }
  if (inQuotes) throw new Error("CSV: unterminated quoted field")
  if (field !== "" || row.length) {
    row.push(field)
    if (!(row.length === 1 && row[0] === "")) records.push(row)
  }
  const header = (records.shift() ?? []).map((h) => h.trim())
  const ragged: number[] = []
  records.forEach((r, idx) => {
    if (r.length !== header.length) ragged.push(idx + 1)
  })
  return { header, rows: records, ragged }
}

export function toCsv(header: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? "" : String(v)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [header.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n") + "\n"
}
