/**
 * Per-agent X25519 + Ed25519 identity keys, stored on the box (gitignored, chmod 600).
 * Secrets are never returned by listIdentities() and are never logged.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "node:fs"
import path from "node:path"
import { ed25519, x25519 } from "@noble/curves/ed25519.js"
import { identityDir, sanitizeId, writePublicFile, writeSecretFile, sigilChannelDataDir, ensureDataDir } from "./store"
import type { PublicIdentity, SecretIdentity } from "./types"

function hex(b: Uint8Array): string {
  return Buffer.from(b).toString("hex")
}

export function createIdentity(id: string): PublicIdentity {
  const safe = sanitizeId(id)
  const dir = identityDir(safe)
  const edSkPath = path.join(dir, "ed25519.sk")
  if (fs.existsSync(edSkPath)) throw new Error(`identity already exists: ${safe}`)

  const ed25519Secret = ed25519.utils.randomPrivateKey()
  const ed25519Public = ed25519.getPublicKey(ed25519Secret)
  const x25519Secret = x25519.utils.randomPrivateKey()
  const x25519Public = x25519.getPublicKey(x25519Secret)
  const createdAt = Date.now()

  writeSecretFile(edSkPath, ed25519Secret)
  writeSecretFile(path.join(dir, "x25519.sk"), x25519Secret)
  writePublicFile(path.join(dir, "ed25519.pk"), ed25519Public)
  writePublicFile(path.join(dir, "x25519.pk"), x25519Public)
  fs.writeFileSync(
    path.join(dir, "meta.json"),
    JSON.stringify({ id: safe, createdAt }, null, 2),
    { mode: 0o644 },
  )

  return {
    id: safe,
    ed25519PublicKeyHex: hex(ed25519Public),
    x25519PublicKeyHex: hex(x25519Public),
    createdAt,
    keyPath: dir,
  }
}

export function loadSecretIdentity(id: string): SecretIdentity {
  const safe = sanitizeId(id)
  const dir = identityDir(safe)
  const edSk = path.join(dir, "ed25519.sk")
  const xSk = path.join(dir, "x25519.sk")
  if (!fs.existsSync(edSk) || !fs.existsSync(xSk)) throw new Error(`identity not found: ${safe}`)
  const ed25519Secret = new Uint8Array(fs.readFileSync(edSk))
  const x25519Secret = new Uint8Array(fs.readFileSync(xSk))
  if (ed25519Secret.length !== 32 || x25519Secret.length !== 32) throw new Error(`corrupt identity key: ${safe}`)
  const pub = publicFromDir(safe, dir, Date.now())
  return { ...pub, ed25519Secret, x25519Secret }
}

export function loadPublicIdentity(id: string): PublicIdentity {
  const safe = sanitizeId(id)
  const dir = path.join(ensureDataDir(), "identities", safe)
  if (!fs.existsSync(path.join(dir, "ed25519.pk"))) throw new Error(`identity not found: ${safe}`)
  let createdAt = 0
  const metaPath = path.join(dir, "meta.json")
  if (fs.existsSync(metaPath)) {
    try {
      createdAt = Number(JSON.parse(fs.readFileSync(metaPath, "utf8")).createdAt) || 0
    } catch {
      createdAt = 0
    }
  }
  return publicFromDir(safe, dir, createdAt)
}

function publicFromDir(id: string, dir: string, createdAt: number): PublicIdentity {
  const edPk = new Uint8Array(fs.readFileSync(path.join(dir, "ed25519.pk")))
  const xPk = new Uint8Array(fs.readFileSync(path.join(dir, "x25519.pk")))
  return {
    id,
    ed25519PublicKeyHex: hex(edPk),
    x25519PublicKeyHex: hex(xPk),
    createdAt,
    keyPath: dir,
  }
}

export function listIdentities(): PublicIdentity[] {
  const root = path.join(sigilChannelDataDir(), "identities")
  if (!fs.existsSync(root)) return []
  const out: PublicIdentity[] = []
  for (const name of fs.readdirSync(root)) {
    const dir = path.join(root, name)
    if (!fs.statSync(dir).isDirectory()) continue
    if (!fs.existsSync(path.join(dir, "ed25519.pk"))) continue
    try {
      out.push(loadPublicIdentity(name))
    } catch {
      /* skip unreadable */
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

export function findIdentityByEd25519(pubHex: string): PublicIdentity | null {
  const want = pubHex.trim().toLowerCase()
  return listIdentities().find((i) => i.ed25519PublicKeyHex === want) ?? null
}

export function secretFileMode(id: string, which: "ed25519" | "x25519"): number {
  const dir = path.join(ensureDataDir(), "identities", sanitizeId(id))
  return fs.statSync(path.join(dir, `${which}.sk`)).mode & 0o777
}
