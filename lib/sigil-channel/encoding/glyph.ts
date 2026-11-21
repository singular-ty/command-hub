/**
 * Glyph layer: a SIGIL2VEC vector as the message payload.
 * The vector comes from the hub's SIGIL2VEC index (by id) or is embedded now with the hub's
 * real embedder (Ollama / OpenAI when configured, else the deterministic local hashed n-gram
 * encoder — the provider/model are carried so vectors from different spaces are never mixed).
 * Wire: unit-normalised, symmetric int8 quantisation with a float32 scale (cosine to the
 * original >= 0.999 for typical embedding dims).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { ByteReader, ByteWriter } from "./bytes"

export const GLYPH_MAX_DIM = 4096

export type GlyphSource = "sigil2vec-index" | "embed"

export type Glyph = {
  label: string
  source: GlyphSource
  /** SIGIL2VEC index entry id when source is sigil2vec-index. */
  sigilId?: string
  provider: string
  model: string
  /** Unit-norm vector. */
  vector: number[]
}

export function normalize(v: number[]): number[] {
  if (!Array.isArray(v) || v.length === 0) throw new Error("empty vector")
  if (v.length > GLYPH_MAX_DIM) throw new Error(`vector too long (${v.length} > ${GLYPH_MAX_DIM})`)
  let s = 0
  for (const x of v) {
    if (typeof x !== "number" || !Number.isFinite(x)) throw new Error("vector has a non-finite component")
    s += x * x
  }
  if (s === 0) throw new Error("zero vector")
  const n = Math.sqrt(s)
  return v.map((x) => x / n)
}

export function cosineSim(a: number[], b: number[]): number {
  if (a.length !== b.length) throw new Error("dimension mismatch")
  let d = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return d / (Math.sqrt(na) * Math.sqrt(nb))
}

export function makeGlyph(g: Omit<Glyph, "vector"> & { vector: number[] }): Glyph {
  const label = g.label.trim().slice(0, 64)
  if (!label) throw new Error("glyph label required")
  return { ...g, label, provider: g.provider.slice(0, 64), model: g.model.slice(0, 96), vector: normalize(g.vector) }
}

/** Quantise to int8 with a per-vector scale. Returns the bytes and the dequantised unit vector. */
export function quantize(v: number[]): { scale: number; q: Int8Array } {
  const u = normalize(v)
  let maxAbs = 0
  for (const x of u) maxAbs = Math.max(maxAbs, Math.abs(x))
  const scale = maxAbs / 127
  const q = new Int8Array(u.length)
  for (let i = 0; i < u.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(u[i] / scale)))
  return { scale, q }
}

export function dequantize(scale: number, q: Int8Array): number[] {
  return normalize(Array.from(q, (x) => x * scale))
}

const SOURCE_CODE: Record<GlyphSource, number> = { "sigil2vec-index": 1, embed: 2 }

export function encodeGlyph(g: Glyph, w = new ByteWriter()): ByteWriter {
  const { scale, q } = quantize(g.vector)
  w.str8(g.label).u8(SOURCE_CODE[g.source]).str8(g.sigilId ?? "").str8(g.provider).str8(g.model)
  w.u16(q.length).f32(scale).bytes(new Uint8Array(q.buffer, q.byteOffset, q.length))
  return w
}

export function decodeGlyph(r: ByteReader): Glyph {
  const label = r.str8()
  const code = r.u8()
  const source = (Object.entries(SOURCE_CODE).find(([, c]) => c === code)?.[0] as GlyphSource | undefined)
  if (!source) throw new Error(`unknown glyph source ${code}`)
  const sigilId = r.str8()
  const provider = r.str8()
  const model = r.str8()
  const dim = r.u16()
  if (dim === 0 || dim > GLYPH_MAX_DIM) throw new Error(`bad glyph dim ${dim}`)
  const scale = r.f32()
  if (!(scale > 0) || !Number.isFinite(scale)) throw new Error("bad glyph scale")
  const raw = r.bytes(dim)
  const q = new Int8Array(raw.buffer, raw.byteOffset, dim)
  return { label, source, ...(sigilId ? { sigilId } : {}), provider, model, vector: dequantize(scale, q) }
}
