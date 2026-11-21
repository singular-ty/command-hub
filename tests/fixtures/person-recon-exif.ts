/**
 * Builds real EXIF structures (little/big-endian TIFF, JPEG APP1, PNG eXIf) for person-recon tests — spec-shaped bytes,
 * no binary blobs committed. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import zlib from "zlib"

type Entry = { tag: number; type: number; count: number; data: Buffer } | { tag: number; ptr: number }
const SZ: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

export const ascii = (tag: number, v: string): Entry => ({ tag, type: 2, count: v.length + 1, data: Buffer.from(v + "\0", "latin1") })
export const short = (tag: number, v: number, le = true): Entry => {
  const b = Buffer.alloc(2)
  le ? b.writeUInt16LE(v) : b.writeUInt16BE(v)
  return { tag, type: 3, count: 1, data: b }
}
export const byte = (tag: number, v: number[]): Entry => ({ tag, type: 1, count: v.length, data: Buffer.from(v) })
export const rationals = (tag: number, vals: Array<[number, number]>, le = true): Entry => {
  const b = Buffer.alloc(8 * vals.length)
  vals.forEach(([n, d], i) => {
    if (le) {
      b.writeUInt32LE(n, i * 8)
      b.writeUInt32LE(d, i * 8 + 4)
    } else {
      b.writeUInt32BE(n, i * 8)
      b.writeUInt32BE(d, i * 8 + 4)
    }
  })
  return { tag, type: 5, count: vals.length, data: b }
}
export const ptr = (tag: number, ifdIndex: number): Entry => ({ tag, ptr: ifdIndex })

/** ifds[0] is IFD0; `ptr` entries reference another ifd index (Exif 0x8769, GPS 0x8825). */
export function buildTiff(ifds: Entry[][], le = true): Buffer {
  const sizes = ifds.map((es) => 2 + 12 * es.length + 4 + es.reduce((a, e) => a + ("data" in e && e.data.length > 4 ? e.data.length + (e.data.length % 2) : 0), 0))
  const offs: number[] = []
  let o = 8
  for (const s of sizes) {
    offs.push(o)
    o += s
  }
  const out = Buffer.alloc(o)
  out.write(le ? "II" : "MM", 0, "latin1")
  const w16 = (v: number, at: number) => (le ? out.writeUInt16LE(v, at) : out.writeUInt16BE(v, at))
  const w32 = (v: number, at: number) => (le ? out.writeUInt32LE(v, at) : out.writeUInt32BE(v, at))
  w16(42, 2)
  w32(8, 4)
  ifds.forEach((es, i) => {
    const base = offs[i]
    const sorted = [...es].sort((a, b) => a.tag - b.tag)
    w16(sorted.length, base)
    let data = base + 2 + 12 * sorted.length + 4
    sorted.forEach((e, k) => {
      const at = base + 2 + 12 * k
      w16(e.tag, at)
      if ("ptr" in e) {
        w16(4, at + 2)
        w32(1, at + 4)
        w32(offs[e.ptr], at + 8)
        return
      }
      w16(e.type, at + 2)
      w32(e.count, at + 4)
      if (e.data.length !== e.count * SZ[e.type]) throw new Error(`bad count for tag ${e.tag}`)
      if (e.data.length <= 4) e.data.copy(out, at + 8)
      else {
        w32(data, at + 8)
        e.data.copy(out, data)
        data += e.data.length + (e.data.length % 2)
      }
    })
    w32(0, base + 2 + 12 * sorted.length)
  })
  return out
}

/** London (Westminster) sample: 51°30'2.52"N 0°7'28.56"W, alt 35 m, direction 291.5. */
export function sampleTiff(le = true): Buffer {
  return buildTiff(
    [
      [ascii(0x010f, "TestCam"), ascii(0x0110, "Model X1"), ascii(0x0131, "FixtureWriter 1.0"), ascii(0x013b, "Jane Operator"), ascii(0x0132, "2026:11:20 10:11:12"), ptr(0x8769, 1), ptr(0x8825, 2)],
      [ascii(0x9003, "2026:11:20 10:11:12"), ascii(0x9011, "+00:00"), ascii(0xa431, "SN-0042")],
      [
        byte(0x0000, [2, 3, 0, 0]),
        ascii(0x0001, "N"),
        rationals(0x0002, [[51, 1], [30, 1], [252, 100]], le),
        ascii(0x0003, "W"),
        rationals(0x0004, [[0, 1], [7, 1], [2856, 100]], le),
        byte(0x0005, [0]),
        rationals(0x0006, [[35, 1]], le),
        rationals(0x0007, [[10, 1], [11, 1], [12, 1]], le),
        rationals(0x0011, [[2915, 10]], le),
        ascii(0x001d, "2026:11:20"),
      ],
    ],
    le,
  )
}

export function jpegWithExif(tiff: Buffer, xmp?: string): Buffer {
  const seg = (marker: number, payload: Buffer) => {
    const h = Buffer.alloc(4)
    h[0] = 0xff
    h[1] = marker
    h.writeUInt16BE(payload.length + 2, 2)
    return Buffer.concat([h, payload])
  }
  const parts = [Buffer.from([0xff, 0xd8]), seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]))]
  if (xmp) parts.push(seg(0xe1, Buffer.concat([Buffer.from("http://ns.adobe.com/xap/1.0/\0", "latin1"), Buffer.from(xmp, "utf8")])))
  parts.push(seg(0xfe, Buffer.from("fixture comment")), Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]))
  return Buffer.concat(parts)
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, "latin1"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(td) >>> 0)
  return Buffer.concat([len, td, crc])
}
export function pngWithExif(tiff: Buffer): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(1, 0)
  ihdr.writeUInt32BE(1, 4)
  ihdr[8] = 8
  ihdr[9] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("eXIf", tiff),
    pngChunk("tEXt", Buffer.from("Author\0PNG Person", "latin1")),
    pngChunk("IDAT", zlib.deflateSync(Buffer.from([0, 0]))),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}
