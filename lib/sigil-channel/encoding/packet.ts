/**
 * Sigil packet = glyph (SIGIL2VEC vector) + tone (chord) + cymatic (plate modes), binary-encoded,
 * carried base64 inside the AEAD-sealed ChannelPayload (lib/sigil-channel/crypto.ts). The
 * encoding is NOT a cipher — confidentiality and integrity come only from the channel's
 * X25519/HKDF/ChaCha20-Poly1305/Ed25519 layer.
 *
 * The receiver re-derives tone from the glyph and cymatic modes from the tone; a packet whose
 * layers disagree decodes but is flagged (consistency.toneMatchesGlyph / cymaticMatchesTone).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { ByteReader, ByteWriter } from "./bytes"
import { decodeGlyph, encodeGlyph, type Glyph } from "./glyph"
import { analyzeTone, decodeTone, encodeTone, sameTone, toneFromVector, type Tone, type ToneAnalysis } from "./tone"
import { computePattern, cymaticFromTone, decodeCymatic, encodeCymatic, sameCymatic, type CymaticPattern, type CymaticSpec } from "./cymatic"
import { computeAffect, type Affect } from "./affect"

export const PACKET_MAGIC = new Uint8Array([0x53, 0x47, 0x50, 0x31]) // "SGP1"
export const MAX_PACKET_BYTES = 8192

export type SigilPacket = { glyph: Glyph; tone: Tone; cymatic: CymaticSpec }

export type DecodedSigil = {
  packet: SigilPacket
  consistency: { toneMatchesGlyph: boolean; cymaticMatchesTone: boolean }
  tone: ToneAnalysis
  pattern: CymaticPattern
  affect: Affect
}

/** Build all three layers from a glyph. */
export function buildPacket(glyph: Glyph): SigilPacket {
  const tone = toneFromVector(glyph.vector)
  return { glyph, tone, cymatic: cymaticFromTone(tone) }
}

export function encodePacket(p: SigilPacket): Uint8Array {
  const w = new ByteWriter().bytes(PACKET_MAGIC)
  encodeGlyph(p.glyph, w)
  encodeTone(p.tone, w)
  encodeCymatic(p.cymatic, w)
  const out = w.done()
  if (out.length > MAX_PACKET_BYTES) throw new Error(`sigil packet too large (${out.length} bytes)`)
  return out
}

export function decodePacketBytes(b: Uint8Array): SigilPacket {
  if (b.length > MAX_PACKET_BYTES) throw new Error("sigil packet too large")
  const r = new ByteReader(b)
  const magic = r.bytes(4)
  if (!magic.every((x, i) => x === PACKET_MAGIC[i])) throw new Error("bad sigil packet magic")
  const glyph = decodeGlyph(r)
  const tone = decodeTone(r)
  const cymatic = decodeCymatic(r)
  if (cymatic.modes.length !== tone.midi.length) throw new Error("cymatic/tone layer length mismatch")
  r.end()
  return { glyph, tone, cymatic }
}

/** Decode and recompute every derived layer (analysis, pattern, affect). */
export function interpretPacket(p: SigilPacket, opts: { music21CommonName?: string; grid?: number } = {}): DecodedSigil {
  const expectedTone = toneFromVector(p.glyph.vector, p.tone.a4Hz)
  const expectedCymatic = cymaticFromTone(p.tone)
  const tone = analyzeTone(p.tone)
  const pattern = computePattern(p.cymatic, p.tone, opts.grid)
  return {
    packet: p,
    consistency: { toneMatchesGlyph: sameTone(expectedTone, p.tone), cymaticMatchesTone: sameCymatic(expectedCymatic, p.cymatic) },
    tone,
    pattern,
    affect: computeAffect(tone, pattern, opts.music21CommonName),
  }
}

export function toBase64(b: Uint8Array): string {
  return Buffer.from(b).toString("base64")
}

export function fromBase64(s: string): Uint8Array {
  if (typeof s !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error("invalid base64")
  return new Uint8Array(Buffer.from(s, "base64"))
}
