/**
 * Sigil channel service: glyph resolution, packet preview, seal and open.
 * Used by /api/sigil-channel. Embedding is local-only here (Ollama or the offline hashed encoder):
 * sigil content never goes to a cloud embedder.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { embed } from "@/lib/llm"
import { getSigil } from "@/lib/sigil2vec/store"
import { hex, openSealed, openSession, seal } from "./crypto"
import { findIdentityByEd25519, loadPublicIdentity, loadSecretIdentity } from "./identity"
import { makeGlyph, type Glyph } from "./encoding/glyph"
import { buildPacket, decodePacketBytes, encodePacket, fromBase64, interpretPacket, toBase64, type DecodedSigil, type SigilPacket } from "./encoding/packet"
import { analyzeWithMusic21, type Music21Analysis } from "./encoding/music21"

export type GlyphRequest = { sigilId?: string; text?: string; label?: string; embedder?: "local" | "ollama" }

export async function resolveGlyph(req: GlyphRequest): Promise<Glyph> {
  if (req.sigilId) {
    const e = getSigil(String(req.sigilId))
    if (!e) throw new Error(`SIGIL2VEC entry not found: ${req.sigilId}`)
    return makeGlyph({ label: req.label || e.text.slice(0, 64), source: "sigil2vec-index", sigilId: e.id, provider: e.provider, model: e.model, vector: e.vector })
  }
  const text = String(req.text ?? "").trim()
  if (!text) throw new Error("glyph needs sigilId or text")
  if (text.length > 2000) throw new Error("glyph text too long (max 2000)")
  const res = await embed([text], { provider: req.embedder === "ollama" ? "ollama" : "local" })
  return makeGlyph({ label: req.label || text.slice(0, 64), source: "embed", provider: res.provider, model: res.model, vector: res.vectors[0] })
}

export type Interpretation = Omit<DecodedSigil, "packet"> & {
  music21: Music21Analysis
  glyph: { label: string; source: string; sigilId?: string; provider: string; model: string; dim: number; head: number[] }
  packetBytes: number
}

export async function interpret(p: SigilPacket, bytes: number, grid?: number): Promise<Interpretation> {
  const music21 = await analyzeWithMusic21(p.tone.midi)
  const d = interpretPacket(p, { music21CommonName: music21.available ? music21.commonName : undefined, grid })
  const { packet: _packet, ...rest } = d
  return {
    ...rest,
    music21,
    glyph: {
      label: p.glyph.label,
      source: p.glyph.source,
      ...(p.glyph.sigilId ? { sigilId: p.glyph.sigilId } : {}),
      provider: p.glyph.provider,
      model: p.glyph.model,
      dim: p.glyph.vector.length,
      head: p.glyph.vector.slice(0, 8).map((x) => Number(x.toFixed(5))),
    },
    packetBytes: bytes,
  }
}

export async function preview(req: GlyphRequest, grid?: number) {
  const glyph = await resolveGlyph(req)
  const packet = buildPacket(glyph)
  const bytes = encodePacket(packet)
  return { sigilB64: toBase64(bytes), ...(await interpret(packet, bytes.length, grid)) }
}

export async function sealSigil(opts: { from: string; to: string; text?: string; glyph: GlyphRequest; grid?: number }) {
  const sender = loadSecretIdentity(opts.from)
  const recipient = loadPublicIdentity(opts.to)
  const glyph = await resolveGlyph(opts.glyph)
  const packet = buildPacket(glyph)
  const bytes = encodePacket(packet)
  const session = openSession(sender, recipient.x25519PublicKeyHex, recipient.ed25519PublicKeyHex)
  const sealed = seal(session, sender, recipient, { typ: "message", text: String(opts.text ?? "").slice(0, 4000), at: Date.now(), sigil: toBase64(bytes) })
  return {
    rawB64: toBase64(sealed.raw),
    sealedBytes: sealed.raw.length,
    header: { from: sender.id, to: recipient.id, sessionId: hex(sealed.header.sessionId), seq: sealed.header.seq },
    ...(await interpret(packet, bytes.length, opts.grid)),
  }
}

export async function openSigil(opts: { as: string; rawB64: string; grid?: number }) {
  const me = loadSecretIdentity(opts.as)
  const raw = fromBase64(opts.rawB64)
  const r = openSealed(raw, me)
  if (!r.ok) return { ok: false as const, error: r.error }
  const from = findIdentityByEd25519(hex(r.header.senderEd25519))
  const base = {
    ok: true as const,
    verified: true as const,
    from: from?.id ?? null,
    fromEd25519: hex(r.header.senderEd25519),
    to: me.id,
    sessionId: hex(r.header.sessionId),
    seq: r.header.seq,
    text: r.payload.text,
  }
  if (!r.payload.sigil) return { ...base, sigil: null }
  let packet: SigilPacket
  let bytes: Uint8Array
  try {
    bytes = fromBase64(r.payload.sigil)
    packet = decodePacketBytes(bytes)
  } catch (e) {
    return { ...base, sigil: null, sigilError: e instanceof Error ? e.message : "sigil decode failed" }
  }
  return { ...base, sigil: await interpret(packet, bytes.length, opts.grid) }
}
