/**
 * IQ ingest: SigMF (.sigmf-meta + .sigmf-data) and raw interleaved IQ with an
 * operator-declared datatype/sample rate. Center frequency comes only from
 * metadata; when absent it stays null (offsets reported relative to 0 Hz).
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type IqDatatype = "ci16_le" | "ci16_be" | "cf32_le" | "cf32_be" | "ci8" | "cu8"

export interface SigmfMeta {
  sampleRate: number
  datatype: IqDatatype
  centerHz: number | null
  datetime: string | null
  description: string | null
  recorder: string | null
  location: { lat: number; lon: number } | null
  raw: Record<string, unknown>
}

export interface IqData {
  i: Float64Array
  q: Float64Array
  samples: number
  sampleRate: number
  centerHz: number | null
  datatype: IqDatatype
}

const SUPPORTED: IqDatatype[] = ["ci16_le", "ci16_be", "cf32_le", "cf32_be", "ci8", "cu8"]

export function parseSigmfMeta(text: string): SigmfMeta {
  const raw = JSON.parse(text) as Record<string, any>
  const g = raw.global ?? {}
  const dt = String(g["core:datatype"] ?? "")
  if (!SUPPORTED.includes(dt as IqDatatype)) throw new Error(`unsupported SigMF datatype "${dt}"`)
  const sr = Number(g["core:sample_rate"])
  if (!Number.isFinite(sr) || sr <= 0) throw new Error("SigMF core:sample_rate missing")
  const cap = Array.isArray(raw.captures) ? raw.captures[0] ?? {} : {}
  const f = Number(cap["core:frequency"])
  // core:geolocation is a GeoJSON Point [lon, lat(, alt)] per SigMF spec
  const geo = g["core:geolocation"]
  let location: SigmfMeta["location"] = null
  if (geo && Array.isArray(geo.coordinates) && geo.coordinates.length >= 2) {
    const lon = Number(geo.coordinates[0])
    const lat = Number(geo.coordinates[1])
    if (Number.isFinite(lat) && Number.isFinite(lon)) location = { lat, lon }
  }
  return {
    sampleRate: sr,
    datatype: dt as IqDatatype,
    centerHz: Number.isFinite(f) ? f : null,
    datetime: (cap["core:datetime"] as string) ?? (g["dt:datetime"] as string) ?? null,
    description: (g["core:description"] as string) ?? null,
    recorder: (g["core:recorder"] as string) ?? null,
    location,
    raw,
  }
}

export function decodeIq(b: Uint8Array, datatype: IqDatatype, sampleRate: number, centerHz: number | null, maxSamples = 2_000_000): IqData {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const bytesPerComp = datatype.startsWith("cf32") ? 4 : datatype.startsWith("ci16") ? 2 : 1
  const n = Math.min(Math.floor(b.length / (2 * bytesPerComp)), maxSamples)
  const i = new Float64Array(n)
  const q = new Float64Array(n)
  const le = !datatype.endsWith("_be")
  for (let k = 0; k < n; k++) {
    const o = k * 2 * bytesPerComp
    if (datatype.startsWith("cf32")) {
      i[k] = dv.getFloat32(o, le)
      q[k] = dv.getFloat32(o + 4, le)
    } else if (datatype.startsWith("ci16")) {
      i[k] = dv.getInt16(o, le) / 32768
      q[k] = dv.getInt16(o + 2, le) / 32768
    } else if (datatype === "ci8") {
      i[k] = dv.getInt8(o) / 128
      q[k] = dv.getInt8(o + 1) / 128
    } else {
      i[k] = (b[o] - 127.5) / 127.5
      q[k] = (b[o + 1] - 127.5) / 127.5
    }
  }
  return { i, q, samples: n, sampleRate, centerHz, datatype }
}
