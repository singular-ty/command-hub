/**
 * Isolated on-box data dir for identities, replay windows, and inbox.
 * Default: local-data/sigil-channel (gitignored). Mode 0700.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "node:fs"
import path from "node:path"

let override: string | null = null

export function setSigilChannelDataDirForTests(dir: string | null): void {
  override = dir
}

export function sigilChannelDataDir(env: Record<string, string | undefined> = process.env): string {
  if (override) return override
  const fromEnv = env.SIGIL_CHANNEL_DATA_DIR?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  return path.resolve(process.cwd(), "local-data", "sigil-channel")
}

export function ensureDataDir(): string {
  const dir = sigilChannelDataDir()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function identityDir(id: string): string {
  const safe = sanitizeId(id)
  const dir = path.join(ensureDataDir(), "identities", safe)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export function sanitizeId(id: string): string {
  const s = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "")
  if (!s || s.length > 64) throw new Error("invalid identity id")
  return s
}

export function writeSecretFile(file: string, bytes: Uint8Array): void {
  fs.writeFileSync(file, bytes, { mode: 0o600 })
  fs.chmodSync(file, 0o600)
}

export function writePublicFile(file: string, bytes: Uint8Array): void {
  fs.writeFileSync(file, bytes, { mode: 0o644 })
}
