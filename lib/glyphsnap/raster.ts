/**
 * Server-side stroke rasteriser + minimal grayscale PNG encoder.
 * The hub renders captures itself (it does not trust client images), so the
 * stored PNG and its SHA-256 are deterministic for given strokes.
 * Framing: bounding box of all points scaled (aspect kept) into size - 2*margin,
 * centred; round-capped strokes; 4x supersampling; ink 255 on 0.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { deflateSync } from "node:zlib"
import type { Stroke } from "./types"

export const RENDERER_ID = "glyphsnap-raster/v1"
const SS = 4

export function rasterizeStrokes(strokes: Stroke[], size: number): Uint8Array {
  const pts = strokes.flatMap((s) => s.points)
  if (pts.length === 0) throw new Error("no points")
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of pts) {
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const W = size * SS
  const margin = W * 0.1
  const extent = Math.max(maxX - minX, maxY - minY, 1e-6)
  const scale = (W - 2 * margin) / extent
  const offX = (W - (maxX - minX) * scale) / 2
  const offY = (W - (maxY - minY) * scale) / 2
  const r = Math.max(1, (size / 32) * 1.5) * SS // stroke radius in supersampled px
  const hi = new Uint8Array(W * W)
  const map = (x: number, y: number): [number, number] => [(x - minX) * scale + offX, (y - minY) * scale + offY]
  const stamp = (ax: number, ay: number, bx: number, by: number) => {
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + r))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)), y1 = Math.min(W - 1, Math.ceil(Math.max(ay, by) + r))
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5
        let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const qx = ax + t * dx - px, qy = ay + t * dy - py
        if (qx * qx + qy * qy <= r * r) hi[y * W + x] = 1
      }
    }
  }
  for (const s of strokes) {
    if (s.points.length === 1) {
      const [x, y] = map(s.points[0][0], s.points[0][1])
      stamp(x, y, x, y)
      continue
    }
    for (let i = 1; i < s.points.length; i++) {
      const [ax, ay] = map(s.points[i - 1][0], s.points[i - 1][1])
      const [bx, by] = map(s.points[i][0], s.points[i][1])
      stamp(ax, ay, bx, by)
    }
  }
  const out = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0
      for (let yy = 0; yy < SS; yy++) for (let xx = 0; xx < SS; xx++) sum += hi[(y * SS + yy) * W + x * SS + xx]
      out[y * size + x] = Math.round((sum * 255) / (SS * SS))
    }
  }
  return out
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** 8-bit grayscale PNG (color type 0), filter 0 rows, zlib level 9. */
export function encodeGrayPng(pixels: Uint8Array, width: number, height: number): Buffer {
  if (pixels.length !== width * height) throw new Error("pixel buffer size mismatch")
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 0
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const raw = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0
    Buffer.from(pixels.buffer, pixels.byteOffset + y * width, width).copy(raw, y * (width + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ])
}

export function renderStrokesPng(strokes: Stroke[], size: number): Buffer {
  return encodeGrayPng(rasterizeStrokes(strokes, size), size, size)
}
