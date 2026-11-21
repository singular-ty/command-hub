/**
 * Kepler intelligence page: rebuild map entities from datasets the operator uploaded
 * (persisted in the browser's CommandHubKeplerDB via lib/storage/kepler-store.ts).
 * Replaces auto-loading a bundled sample network on page open.
 * Row layout matches heimdallParser.toKeplerDataset:
 * [name, type, latitude, longitude, confidence, metadataJSON, source].
 *
 * Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC
 */
export type KeplerEntityType = "person" | "organization" | "location" | "patent" | "technology" | "unknown"
export interface KeplerEntity {
  id: string
  name: string
  type: KeplerEntityType
  latitude?: number
  longitude?: number
  confidence: number
  metadata: Record<string, unknown>
  source: string
}

const TYPES: KeplerEntityType[] = ["person", "organization", "location", "patent", "technology", "unknown"]

function finite(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

function parseMeta(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>
  if (typeof v !== "string" || !v) return {}
  try {
    const o = JSON.parse(v)
    return o && typeof o === "object" && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

export function entitiesFromKeplerRows(rows: unknown, idPrefix: string, fallbackSource: string): KeplerEntity[] {
  if (!Array.isArray(rows)) return []
  const out: KeplerEntity[] = []
  rows.forEach((row, i) => {
    if (!Array.isArray(row)) return
    const type = TYPES.includes(row[1]) ? (row[1] as KeplerEntityType) : "unknown"
    const lat = finite(row[2])
    const lng = finite(row[3])
    out.push({
      id: `${idPrefix}_entity_${i}`,
      name: String(row[0] ?? `entity ${i + 1}`),
      type,
      latitude: lat !== undefined && lat >= -90 && lat <= 90 ? lat : undefined,
      longitude: lng !== undefined && lng >= -180 && lng <= 180 ? lng : undefined,
      confidence: finite(row[4]) ?? 0,
      metadata: parseMeta(row[5]),
      source: typeof row[6] === "string" && row[6] ? row[6] : fallbackSource,
    })
  })
  return out
}

/** Entities for every stored dataset ({ id, name, data: keplerDataset }). */
export function entitiesFromStoredDatasets(datasets: unknown): KeplerEntity[] {
  if (!Array.isArray(datasets)) return []
  return datasets.flatMap((d) => {
    const ds = d as { id?: string; name?: string; data?: { data?: { rows?: unknown } } }
    return entitiesFromKeplerRows(ds?.data?.data?.rows, String(ds?.id ?? "dataset"), String(ds?.name ?? "upload"))
  })
}
