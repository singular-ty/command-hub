/**
 * Real session crypto tests for the sigil-harmonic channel.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { setSigilChannelDataDirForTests } from "@/lib/sigil-channel/store"
import { createIdentity, loadSecretIdentity, secretFileMode } from "@/lib/sigil-channel/identity"
import {
  hex,
  openSealed,
  openSession,
  seal,
  tryDecryptWithKey,
} from "@/lib/sigil-channel/crypto"

describe("sigil-channel crypto", () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "sigil-crypto-"))
    setSigilChannelDataDirForTests(dir)
  })
  afterEach(() => {
    setSigilChannelDataDirForTests(null)
    rmSync(dir, { recursive: true, force: true })
  })

  function pair() {
    const alicePub = createIdentity("alice")
    const bobPub = createIdentity("bob")
    const alice = loadSecretIdentity("alice")
    const bob = loadSecretIdentity("bob")
    return { alicePub, bobPub, alice, bob }
  }

  it("stores identity secrets as mode 0600 under the isolated data dir", () => {
    const pub = createIdentity("alice")
    expect(pub.keyPath.startsWith(dir)).toBe(true)
    expect(secretFileMode("alice", "ed25519")).toBe(0o600)
    expect(secretFileMode("alice", "x25519")).toBe(0o600)
    expect(statSync(path.join(pub.keyPath, "ed25519.sk")).mode & 0o077).toBe(0)
  })

  it("round-trips a sealed message (encrypt, sign, verify, decrypt)", () => {
    const { alice, bob, bobPub } = pair()
    const session = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const sealed = seal(session, alice, bobPub, { typ: "message", text: "hello from alice", at: 1 })
    const opened = openSealed(sealed.raw, bob)
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    expect(opened.payload.text).toBe("hello from alice")
    expect(opened.header.seq).toBe(0)
    expect(hex(opened.header.senderEd25519)).toBe(alice.ed25519PublicKeyHex)
  })

  it("rejects a tampered ciphertext", () => {
    const { alice, bob, bobPub } = pair()
    const session = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const sealed = seal(session, alice, bobPub, { typ: "message", text: "intact", at: 1 })
    const tampered = new Uint8Array(sealed.raw)
    tampered[tampered.length - 80] ^= 0x01
    const opened = openSealed(tampered, bob)
    expect(opened.ok).toBe(false)
    if (opened.ok) return
    expect(opened.error).toMatch(/signature rejected|decryption failed|parse/)
  })

  it("fails when the recipient key is wrong", () => {
    const { alice, bobPub } = pair()
    createIdentity("carol")
    const carol = loadSecretIdentity("carol")
    const session = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const sealed = seal(session, alice, bobPub, { typ: "message", text: "for bob only", at: 1 })
    const opened = openSealed(sealed.raw, carol)
    expect(opened.ok).toBe(false)
    if (opened.ok) return
    expect(opened.error).toMatch(/recipient mismatch/)
  })

  it("rejects a replay of the same (session, seq)", () => {
    const { alice, bob, bobPub } = pair()
    const session = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const sealed = seal(session, alice, bobPub, { typ: "message", text: "once", at: 1 })
    expect(openSealed(sealed.raw, bob).ok).toBe(true)
    const again = openSealed(sealed.raw, bob)
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.error).toBe("replay rejected")
  })

  it("forward secrecy: an old session AEAD key cannot decrypt a new session", () => {
    const { alice, bob, bobPub } = pair()
    const s1 = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const first = seal(s1, alice, bobPub, { typ: "message", text: "session-1", at: 1 })
    const oldKey = new Uint8Array(s1.aeadKey)
    const opened1 = openSealed(first.raw, bob)
    expect(opened1.ok).toBe(true)

    const s2 = openSession(alice, bobPub.x25519PublicKeyHex, bobPub.ed25519PublicKeyHex)
    const second = seal(s2, alice, bobPub, { typ: "message", text: "session-2", at: 2 })
    expect(hex(s2.sessionId)).not.toBe(hex(s1.sessionId))
    expect(hex(s2.aeadKey)).not.toBe(hex(oldKey))
    const stealth = tryDecryptWithKey(second.ciphertext, oldKey, second.header.nonce)
    expect(stealth).toBeNull()
    const opened2 = openSealed(second.raw, bob)
    expect(opened2.ok).toBe(true)
    if (!opened2.ok) return
    expect(opened2.payload.text).toBe("session-2")
  })
})
