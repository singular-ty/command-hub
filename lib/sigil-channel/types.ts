/**
 * Sigil-harmonic AI-to-AI channel types.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const SIGIL_CHANNEL_VERSION = 1
export const MAGIC = new Uint8Array([0x53, 0x43, 0x30, 0x31]) // "SC01"
export const HOLD = "HOLD_VYRNA_UNSYNC" as const

export type PayloadType = "message" | "action"

export type PublicIdentity = {
  id: string
  ed25519PublicKeyHex: string
  x25519PublicKeyHex: string
  createdAt: number
  keyPath: string
}

export type SecretIdentity = PublicIdentity & {
  /** 32-byte Ed25519 seed. Never serialized to the API or logs. */
  ed25519Secret: Uint8Array
  /** 32-byte X25519 scalar. Never serialized to the API or logs. */
  x25519Secret: Uint8Array
}

export type SessionKeys = {
  sessionId: Uint8Array
  ephemeralPublic: Uint8Array
  ephemeralSecret: Uint8Array
  /** 32-byte ChaCha20-Poly1305 key from HKDF. */
  aeadKey: Uint8Array
  nextSeq: number
}

export type WireHeader = {
  version: number
  senderEd25519: Uint8Array
  recipientEd25519: Uint8Array
  senderX25519: Uint8Array
  ephemeralX25519: Uint8Array
  sessionId: Uint8Array
  seq: number
  nonce: Uint8Array
}

export type SealedMessage = {
  header: WireHeader
  ciphertext: Uint8Array
  signature: Uint8Array
  raw: Uint8Array
}

export type ChannelPayload = {
  typ: PayloadType
  text: string
  action?: string
  at: number
  /** base64 sigil packet (glyph + tone + cymatic), see encoding/packet.ts. Inside the AEAD. */
  sigil?: string
}

export type OpenedMessage = {
  fromId: string
  toId: string
  sessionIdHex: string
  seq: number
  payload: ChannelPayload
  verified: true
}

export type VerifyFailure = {
  ok: false
  error: string
}

export type ActionDispatch = {
  authorized: boolean
  reason: string
  action: string
  /** Actions are never executed here; the gate result is recorded only. */
  executed: false
}
