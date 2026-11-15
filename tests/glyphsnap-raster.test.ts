import { describe, expect, it } from "vitest"
import { inflateSync } from "node:zlib"
import { encodeGrayPng, rasterizeStrokes, renderStrokesPng } from "@/lib/glyphsnap/raster"
import { testStrokes } from "./glyphsnap-helpers"

function decode(png: Buffer) {
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let off = 8
  let w = 0, h = 0
  const idat: Buffer[] = []
  while (off < png.length) {
    const len = png.readUInt32BE(off)
    const type = png.toString("ascii", off + 4, off + 8)
    const data = png.subarray(off + 8, off + 8 + len)
    if (type === "IHDR") {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      expect(data[8]).toBe(8)
      expect(data[9]).toBe(0)
    }
    if (type === "IDAT") idat.push(data)
    off += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const px = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    expect(raw[y * (w + 1)]).toBe(0)
    px.set(raw.subarray(y * (w + 1) + 1, (y + 1) * (w + 1)), y * w)
  }
  return { w, h, px }
}

describe("glyphsnap raster + PNG", () => {
  it("encodes a decodable 8-bit grayscale PNG that round-trips pixels", () => {
    const px = rasterizeStrokes(testStrokes("circle", 1), 64)
    const d = decode(encodeGrayPng(px, 64, 64))
    expect(d.w).toBe(64)
    expect(d.h).toBe(64)
    expect(Buffer.from(d.px).equals(Buffer.from(px))).toBe(true)
  })

  it("is deterministic and draws ink inside a margin", () => {
    const a = renderStrokesPng(testStrokes("cross", 2), 32)
    const b = renderStrokesPng(testStrokes("cross", 2), 32)
    expect(a.equals(b)).toBe(true)
    const { px } = decode(a)
    expect(Math.max(...px)).toBe(255)
    for (let x = 0; x < 32; x++) expect(px[x]).toBe(0) // top row is margin
  })

  it("different shapes give different renders", () => {
    expect(renderStrokesPng(testStrokes("circle", 3), 64).equals(renderStrokesPng(testStrokes("zigzag", 3), 64))).toBe(false)
  })
})
