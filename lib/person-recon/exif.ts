/**
 * Native, dependency-free metadata extraction for media the OPERATOR provides (JPEG APP1/EXIF + XMP,
 * TIFF, PNG eXIf/tEXt/iTXt). Pulls what modern geolocation OSINT relies on: GPS position/altitude/
 * direction/time, capture time + UTC offset, device make/model/serials, lens, owner/artist/software.
 * Media is processed in memory and never stored; only the extracted fields (and the SHA-256) are kept.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash } from "crypto"

export interface MediaMeta {
  sha256: string
  format: "jpeg" | "tiff" | "png" | "unknown"
  bytes: number
  tags: Record<string, string>
  gps?: { lat: number; lon: number; alt?: number; direction?: number; time?: string }
  captured?: string
  device?: string
  serials: string[]
  people: string[]
  software?: string
  warnings: string[]
}

const IFD0: Record<number, string> = { 0x010e: "ImageDescription", 0x010f: "Make", 0x0110: "Model", 0x0131: "Software", 0x0132: "DateTime", 0x013b: "Artist", 0x8298: "Copyright", 0xa420: "ImageUniqueID" }
const EXIF: Record<number, string> = { 0x9003: "DateTimeOriginal", 0x9004: "DateTimeDigitized", 0x9010: "OffsetTime", 0x9011: "OffsetTimeOriginal", 0xa420: "ImageUniqueID", 0xa430: "CameraOwnerName", 0xa431: "BodySerialNumber", 0xa433: "LensMake", 0xa434: "LensModel", 0xa435: "LensSerialNumber" }
const SIZES: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

type Val = string | number | number[]

/** Parse a TIFF structure (EXIF payload). Exported for tests. */
export function parseTiff(b: Buffer, warnings: string[] = []): { tags: Record<string, string>; gpsRaw: Record<number, Val> } {
  const tags: Record<string, string> = {}
  const gpsRaw: Record<number, Val> = {}
  if (b.length < 8) return { tags, gpsRaw }
  const le = b.toString("latin1", 0, 2) === "II"
  if (!le && b.toString("latin1", 0, 2) !== "MM") {
    warnings.push("bad TIFF byte order")
    return { tags, gpsRaw }
  }
  const u16 = (o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o))
  const u32 = (o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o))
  const i32 = (o: number) => (le ? b.readInt32LE(o) : b.readInt32BE(o))
  const seen = new Set<number>()
  const readVal = (type: number, count: number, voff: number): Val | null => {
    const size = (SIZES[type] || 0) * count
    if (!size || count > 65535) return null
    const off = size <= 4 ? voff : u32(voff)
    if (off + size > b.length) return null
    switch (type) {
      case 2:
        return b.toString("utf8", off, off + count).replace(/\0+$/, "").trim()
      case 1:
      case 7:
        return count === 1 ? b[off] : b.toString("latin1", off, off + count).replace(/\0+$/, "").trim()
      case 3:
        return count === 1 ? u16(off) : Array.from({ length: count }, (_, i) => u16(off + i * 2))
      case 4:
        return count === 1 ? u32(off) : Array.from({ length: count }, (_, i) => u32(off + i * 4))
      case 9:
        return i32(off)
      case 5:
      case 10:
        return Array.from({ length: count }, (_, i) => {
          const n = type === 5 ? u32(off + i * 8) : i32(off + i * 8)
          const d = type === 5 ? u32(off + i * 8 + 4) : i32(off + i * 8 + 4)
          return d ? n / d : 0
        })
      default:
        return null
    }
  }
  const walk = (ifd: number, names: Record<number, string> | null, depth: number) => {
    if (depth > 4 || seen.has(ifd) || ifd + 2 > b.length) return
    seen.add(ifd)
    const n = u16(ifd)
    if (n > 512) return
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12
      if (e + 12 > b.length) break
      const tag = u16(e)
      const type = u16(e + 2)
      const count = u32(e + 4)
      if (names === null) {
        const v = readVal(type, count, e + 8)
        if (v !== null) gpsRaw[tag] = v
        continue
      }
      if (tag === 0x8769) walk(u32(e + 8), EXIF, depth + 1)
      else if (tag === 0x8825) walk(u32(e + 8), null, depth + 1)
      else if (names[tag]) {
        const v = readVal(type, count, e + 8)
        if (v !== null && String(v).trim()) tags[names[tag]] = Array.isArray(v) ? v.join(" ") : String(v)
      }
    }
  }
  walk(u32(4), IFD0, 0)
  return { tags, gpsRaw }
}

function dms(v: Val | undefined, ref: Val | undefined, neg: string): number | undefined {
  if (!Array.isArray(v) || v.length < 3) return undefined
  const d = v[0] + v[1] / 60 + v[2] / 3600
  if (!Number.isFinite(d)) return undefined
  return String(ref || "").toUpperCase().startsWith(neg) ? -d : d
}

function exifDate(s?: string, offset?: string): string | undefined {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || "")
  if (!m) return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : ""}`
}

function xmp(text: string, tags: Record<string, string>) {
  const grab = (re: RegExp, key: string) => {
    const m = re.exec(text)
    if (m && m[1].trim() && !tags[key]) tags[key] = m[1].trim().slice(0, 300)
  }
  grab(/xmp:CreatorTool(?:="|>)([^"<]+)/, "XMP:CreatorTool")
  grab(/<dc:creator>[\s\S]*?<rdf:li[^>]*>([^<]+)</, "XMP:Creator")
  grab(/photoshop:City(?:="|>)([^"<]+)/, "XMP:City")
  grab(/photoshop:Country(?:="|>)([^"<]+)/, "XMP:Country")
  grab(/exif:GPSLatitude(?:="|>)([^"<]+)/, "XMP:GPSLatitude")
  grab(/exif:GPSLongitude(?:="|>)([^"<]+)/, "XMP:GPSLongitude")
}

export function extractMedia(buf: Buffer): MediaMeta {
  const warnings: string[] = []
  const tags: Record<string, string> = {}
  let gpsRaw: Record<number, Val> = {}
  let format: MediaMeta["format"] = "unknown"
  const merge = (r: { tags: Record<string, string>; gpsRaw: Record<number, Val> }) => {
    Object.assign(tags, r.tags)
    gpsRaw = { ...gpsRaw, ...r.gpsRaw }
  }
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) {
    format = "jpeg"
    let o = 2
    while (o + 4 <= buf.length && buf[o] === 0xff) {
      const marker = buf[o + 1]
      if (marker === 0xda || marker === 0xd9) break
      const len = buf.readUInt16BE(o + 2)
      if (len < 2 || o + 2 + len > buf.length) break
      const seg = buf.subarray(o + 4, o + 2 + len)
      if (marker === 0xe1 && seg.toString("latin1", 0, 6) === "Exif\0\0") merge(parseTiff(seg.subarray(6), warnings))
      else if (marker === 0xe1 && seg.toString("latin1", 0, 29) === "http://ns.adobe.com/xap/1.0/\0") xmp(seg.toString("utf8", 29), tags)
      else if (marker === 0xfe) tags.Comment = seg.toString("utf8").replace(/\0+$/, "").slice(0, 300)
      o += 2 + len
    }
  } else if (buf.length > 8 && (buf.toString("latin1", 0, 4) === "II*\0" || buf.toString("latin1", 0, 4) === "MM\0*")) {
    format = "tiff"
    merge(parseTiff(buf, warnings))
  } else if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) {
    format = "png"
    let o = 8
    while (o + 12 <= buf.length) {
      const len = buf.readUInt32BE(o)
      const type = buf.toString("latin1", o + 4, o + 8)
      if (o + 12 + len > buf.length) break
      const data = buf.subarray(o + 8, o + 8 + len)
      if (type === "eXIf") merge(parseTiff(data, warnings))
      else if (type === "tEXt") {
        const z = data.indexOf(0)
        if (z > 0) tags[`PNG:${data.toString("latin1", 0, z)}`] = data.toString("latin1", z + 1).slice(0, 300)
      } else if (type === "iTXt") {
        const z = data.indexOf(0)
        const key = data.toString("latin1", 0, z)
        const text = data.toString("utf8", z + 1).replace(/^[\0-\x1f]+/, "")
        if (key === "XML:com.adobe.xmp") xmp(text, tags)
        else if (z > 0) tags[`PNG:${key}`] = text.slice(0, 300)
      } else if (type === "IEND") break
      o += 12 + len
    }
  } else warnings.push("unsupported format for native parser (exiftool engine can cover HEIC/MP4/PDF…)")

  const lat = dms(gpsRaw[2], gpsRaw[1], "S")
  const lon = dms(gpsRaw[4], gpsRaw[3], "W")
  let gps: MediaMeta["gps"]
  if (lat !== undefined && lon !== undefined && !(lat === 0 && lon === 0) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    const altArr = gpsRaw[6]
    const alt = Array.isArray(altArr) ? altArr[0] * (gpsRaw[5] === 1 ? -1 : 1) : undefined
    const dir = Array.isArray(gpsRaw[17]) ? gpsRaw[17][0] : undefined
    const ts = Array.isArray(gpsRaw[7]) ? gpsRaw[7].map((x) => String(Math.floor(x)).padStart(2, "0")).join(":") : ""
    const ds = typeof gpsRaw[29] === "string" ? gpsRaw[29].replace(/:/g, "-") : ""
    gps = { lat: +lat.toFixed(6), lon: +lon.toFixed(6), ...(alt !== undefined && Number.isFinite(alt) ? { alt: +alt.toFixed(1) } : {}), ...(dir !== undefined ? { direction: +dir.toFixed(1) } : {}), ...(ds ? { time: `${ds}T${ts || "00:00:00"}Z` } : {}) }
  }
  const device = [tags.Make, tags.Model].filter(Boolean).join(" ").replace(/\s+/g, " ").trim() || undefined
  return {
    sha256: createHash("sha256").update(buf).digest("hex"),
    format,
    bytes: buf.length,
    tags,
    ...(gps ? { gps } : {}),
    captured: exifDate(tags.DateTimeOriginal || tags.DateTime, tags.OffsetTimeOriginal || tags.OffsetTime),
    ...(device ? { device } : {}),
    serials: [tags.BodySerialNumber, tags.LensSerialNumber, tags.ImageUniqueID].filter((x): x is string => Boolean(x)),
    people: [tags.Artist, tags.CameraOwnerName, tags["XMP:Creator"], tags.Copyright].filter((x): x is string => Boolean(x)),
    ...(tags.Software || tags["XMP:CreatorTool"] ? { software: tags.Software || tags["XMP:CreatorTool"] } : {}),
    warnings,
  }
}
