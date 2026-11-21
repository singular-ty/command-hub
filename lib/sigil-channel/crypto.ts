/**
 * Session crypto: ephemeral X25519 ECDH -> HKDF-SHA256 -> ChaCha20-Poly1305,
 * Ed25519 signatures over header+ciphertext, nonce/sequence replay protection.
 * Uses @noble/curves, @noble/ciphers, and @noble/hashes only — no homemade cipher.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "node:fs"
import path from "node:path"
import { ed25519, x25519 } from "@noble/curves/ed25519.js"
import { chacha20poly1305 } from "@noble/ciphers/chacha.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { randomBytes } from "@noble/hashes/utils.js"
import { ensureDataDir } from "./store"
import type { ChannelPayload, SealedMessage, SecretIdentity, SessionKeys, WireHeader } from "./types"
import { MAGIC, SIGIL_CHANNEL_VERSION } from "./types"

const INFO = new TextEncoder().encode("sigil-channel/v1/aead")
const REPLAY_WINDOW = 1024

export function hex(b: Uint8Array): string {
  return Buffer.from(b).toString("hex")
}

export function fromHex(s: string): Uint8Array {
  if (!/^[0-9a-fA-F]*$/.test(s) || s.length % 2) throw new Error("invalid hex")
  return new Uint8Array(Buffer.from(s, "hex"))
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const n = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(n)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n >>> 0, false)
  return b
}

function readU32be(b: Uint8Array, off: number): number {
  return new DataView(b.buffer, b.byteOffset + off, 4).getUint32(0, false)
}

/** HKDF-SHA256 of the X25519 shared secret, bound to both identity keys and the session id. */
export function deriveSessionKey(opts: {
  ephemeralSecret: Uint8Array
  recipientX25519Public: Uint8Array
  senderEd25519Public: Uint8Array
  recipientEd25519Public: Uint8Array
  sessionId: Uint8Array
}): Uint8Array {
  const shared = x25519.scalarMult(opts.ephemeralSecret, opts.recipientX25519Public)
  const ikm = concat(shared, opts.senderEd25519Public, opts.recipientEd25519Public)
  return hkdf(sha256, ikm, opts.sessionId, INFO, 32)
}

/** Recipient derives the same AEAD key from their static X25519 secret and the sender's ephemeral public. */
export function deriveSessionKeyAsRecipient(opts: {
  recipientX25519Secret: Uint8Array
  ephemeralPublic: Uint8Array
  senderEd25519Public: Uint8Array
  recipientEd25519Public: Uint8Array
  sessionId: Uint8Array
}): Uint8Array {
  const shared = x25519.scalarMult(opts.recipientX25519Secret, opts.ephemeralPublic)
  const ikm = concat(shared, opts.senderEd25519Public, opts.recipientEd25519Public)
  return hkdf(sha256, ikm, opts.sessionId, INFO, 32)
}

/** Nonce is unique per (session key, seq): 8-byte session prefix + 4-byte seq. */
export function nonceFor(sessionId: Uint8Array, seq: number): Uint8Array {
  const n = new Uint8Array(12)
  n.set(sessionId.slice(0, 8), 0)
  n.set(u32be(seq), 8)
  return n
}

export function openSession(sender: SecretIdentity, recipientX25519PublicHex: string, recipientEd25519PublicHex: string): SessionKeys {
  const ephemeralSecret = x25519.utils.randomSecretKey()
  const ephemeralPublic = x25519.getPublicKey(ephemeralSecret)
  const sessionId = randomBytes(16)
  const aeadKey = deriveSessionKey({
    ephemeralSecret,
    recipientX25519Public: fromHex(recipientX25519PublicHex),
    senderEd25519Public: fromHex(sender.ed25519PublicKeyHex),
    recipientEd25519Public: fromHex(recipientEd25519PublicHex),
    sessionId,
  })
  return { sessionId, ephemeralPublic, ephemeralSecret, aeadKey, nextSeq: 0 }
}

function encodeHeader(h: WireHeader, ciphertext: Uint8Array): Uint8Array {
  return concat(
    MAGIC,
    new Uint8Array([h.version]),
    h.senderEd25519,
    h.recipientEd25519,
    h.senderX25519,
    h.ephemeralX25519,
    h.sessionId,
    u32be(h.seq),
    h.nonce,
    u32be(ciphertext.length),
    ciphertext,
  )
}

export function seal(session: SessionKeys, sender: SecretIdentity, recipient: { ed25519PublicKeyHex: string; x25519PublicKeyHex: string }, payload: ChannelPayload): SealedMessage {
  const seq = session.nextSeq
  const nonce = nonceFor(session.sessionId, seq)
  const plain = new TextEncoder().encode(JSON.stringify(payload))
  const ciphertext = chacha20poly1305(session.aeadKey, nonce).encrypt(plain)
  const header: WireHeader = {
    version: SIGIL_CHANNEL_VERSION,
    senderEd25519: fromHex(sender.ed25519PublicKeyHex),
    recipientEd25519: fromHex(recipient.ed25519PublicKeyHex),
    senderX25519: fromHex(sender.x25519PublicKeyHex),
    ephemeralX25519: session.ephemeralPublic,
    sessionId: session.sessionId,
    seq,
    nonce,
  }
  const rawUnsigned = encodeHeader(header, ciphertext)
  const signature = ed25519.sign(rawUnsigned, sender.ed25519Secret)
  session.nextSeq = seq + 1
  return { header, ciphertext, signature, raw: concat(rawUnsigned, signature) }
}

export function parseSealed(raw: Uint8Array): SealedMessage {
  const min = 4 + 1 + 32 * 4 + 16 + 4 + 12 + 4 + 16 + 64
  if (raw.length < min) throw new Error("sealed message too short")
  if (raw[0] !== MAGIC[0] || raw[1] !== MAGIC[1] || raw[2] !== MAGIC[2] || raw[3] !== MAGIC[3]) {
    throw new Error("bad magic")
  }
  let o = 4
  const version = raw[o++]
  if (version !== SIGIL_CHANNEL_VERSION) throw new Error(`unsupported version ${version}`)
  const take = (n: number) => {
    const s = raw.slice(o, o + n)
    if (s.length !== n) throw new Error("truncated sealed message")
    o += n
    return s
  }
  const senderEd25519 = take(32)
  const recipientEd25519 = take(32)
  const senderX25519 = take(32)
  const ephemeralX25519 = take(32)
  const sessionId = take(16)
  const seq = readU32be(raw, o)
  o += 4
  const nonce = take(12)
  const ctLen = readU32be(raw, o)
  o += 4
  if (ctLen < 16 || o + ctLen + 64 !== raw.length) throw new Error("bad ciphertext length")
  const ciphertext = take(ctLen)
  const signature = take(64)
  const header: WireHeader = {
    version,
    senderEd25519,
    recipientEd25519,
    senderX25519,
    ephemeralX25519,
    sessionId,
    seq,
    nonce,
  }
  return { header, ciphertext, signature, raw }
}

export type OpenResult =
  | { ok: true; payload: ChannelPayload; header: WireHeader; aeadKey: Uint8Array }
  | { ok: false; error: string }

/**
 * Verify the Ed25519 signature first, then decrypt. Replay is checked after
 * a successful signature so a forger cannot poison the replay window.
 */
export function openSealed(raw: Uint8Array, recipient: SecretIdentity): OpenResult {
  let sealed: SealedMessage
  try {
    sealed = parseSealed(raw)
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "parse failed" }
  }
  const { header, ciphertext, signature, raw: full } = sealed
  const unsigned = full.slice(0, full.length - 64)
  if (!ed25519.verify(signature, unsigned, header.senderEd25519)) {
    return { ok: false, error: "signature rejected" }
  }
  if (hex(header.recipientEd25519) !== recipient.ed25519PublicKeyHex) {
    return { ok: false, error: "recipient mismatch" }
  }
  const expectedNonce = nonceFor(header.sessionId, header.seq)
  if (expectedNonce.length !== header.nonce.length || !expectedNonce.every((b, i) => b === header.nonce[i])) {
    return { ok: false, error: "nonce mismatch" }
  }
  if (isReplay(recipient.id, header.sessionId, header.seq)) {
    return { ok: false, error: "replay rejected" }
  }
  const aeadKey = deriveSessionKeyAsRecipient({
    recipientX25519Secret: recipient.x25519Secret,
    ephemeralPublic: header.ephemeralX25519,
    senderEd25519Public: header.senderEd25519,
    recipientEd25519Public: header.recipientEd25519,
    sessionId: header.sessionId,
  })
  let plain: Uint8Array
  try {
    plain = chacha20poly1305(aeadKey, header.nonce).decrypt(ciphertext)
  } catch {
    return { ok: false, error: "decryption failed" }
  }
  let payload: ChannelPayload
  try {
    payload = JSON.parse(new TextDecoder().decode(plain)) as ChannelPayload
    if (payload.typ !== "message" && payload.typ !== "action") throw new Error("bad typ")
    if (typeof payload.text !== "string") throw new Error("bad text")
    if (payload.sigil !== undefined && typeof payload.sigil !== "string") throw new Error("bad sigil")
  } catch {
    return { ok: false, error: "payload rejected" }
  }
  recordSeq(recipient.id, header.sessionId, header.seq)
  return { ok: true, payload, header, aeadKey }
}

type ReplayFile = { sessions: Record<string, { maxSeq: number; seen: number[] }> }

function replayPath(recipientId: string): string {
  const dir = path.join(ensureDataDir(), "replay")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return path.join(dir, `${recipientId}.json`)
}

function loadReplay(recipientId: string): ReplayFile {
  const p = replayPath(recipientId)
  if (!fs.existsSync(p)) return { sessions: {} }
  try {
    return JSON.parse(fs.readFileSync(p, "utf8")) as ReplayFile
  } catch {
    return { sessions: {} }
  }
}

export function isReplay(recipientId: string, sessionId: Uint8Array, seq: number): boolean {
  const rec = loadReplay(recipientId).sessions[hex(sessionId)]
  if (!rec) return false
  if (rec.seen.includes(seq)) return true
  if (seq + REPLAY_WINDOW <= rec.maxSeq) return true
  return false
}

function recordSeq(recipientId: string, sessionId: Uint8Array, seq: number): void {
  const file = loadReplay(recipientId)
  const key = hex(sessionId)
  const rec = file.sessions[key] ?? { maxSeq: -1, seen: [] }
  rec.maxSeq = Math.max(rec.maxSeq, seq)
  if (!rec.seen.includes(seq)) rec.seen.push(seq)
  rec.seen = rec.seen.filter((s) => s + REPLAY_WINDOW > rec.maxSeq).sort((a, b) => a - b)
  file.sessions[key] = rec
  const p = replayPath(recipientId)
  fs.writeFileSync(p, JSON.stringify(file), { mode: 0o600 })
}

/** Test hook: try to decrypt a ciphertext with an arbitrary AEAD key. */
export function tryDecryptWithKey(ciphertext: Uint8Array, key: Uint8Array, nonce: Uint8Array): Uint8Array | null {
  try {
    return chacha20poly1305(key, nonce).decrypt(ciphertext)
  } catch {
    return null
  }
}
