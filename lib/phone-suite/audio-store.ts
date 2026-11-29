/**
 * Short-lived TTS clips for Twilio <Play>. Random 128-bit ids, 10-minute expiry, served only by
 * /api/phone-suite/audio/[id] (ids are validated against /^[a-f0-9]{32}$/ — no path input).
 * Each clip URL is a capability: ?exp=<ms>&sig=HMAC-SHA256(audio.key, id.exp). audio.key is a random
 * 32-byte key created on first use (chmod 600). Without a valid, unexpired sig the route refuses.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { dataDir, nowOf, type SuiteHooks } from "./store"

const TTL_MS = 10 * 60_000
const dir = (h?: SuiteHooks) => path.join(dataDir(h), "audio")

export function putClip(mp3: Uint8Array, h?: SuiteHooks): string {
  const id = crypto.randomBytes(16).toString("hex")
  fs.mkdirSync(dir(h), { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dir(h), `${id}.mp3`), mp3, { mode: 0o600 })
  sweep(h)
  return id
}

export function getClip(id: string, h?: SuiteHooks): Uint8Array | null {
  if (!/^[a-f0-9]{32}$/.test(id)) return null
  const p = path.join(dir(h), `${id}.mp3`)
  try {
    const st = fs.statSync(p)
    if (nowOf(h) - st.mtimeMs > TTL_MS) {
      fs.rmSync(p, { force: true })
      return null
    }
    return new Uint8Array(fs.readFileSync(p))
  } catch {
    return null
  }
}

function sweep(h?: SuiteHooks) {
  try {
    for (const f of fs.readdirSync(dir(h))) {
      if (!/^[a-f0-9]{32}\.mp3$/.test(f)) continue
      const p = path.join(dir(h), f)
      if (nowOf(h) - fs.statSync(p).mtimeMs > TTL_MS) fs.rmSync(p, { force: true })
    }
  } catch {
    /* empty dir */
  }
}

function audioKey(h?: SuiteHooks): Buffer {
  const p = path.join(dataDir(h), "audio.key")
  try {
    const k = fs.readFileSync(p)
    if (k.length >= 32) return k
  } catch {
    /* create below */
  }
  fs.mkdirSync(dataDir(h), { recursive: true, mode: 0o700 })
  const k = crypto.randomBytes(32)
  fs.writeFileSync(p, k, { mode: 0o600 })
  return k
}

function sigOf(id: string, exp: number, h?: SuiteHooks): string {
  return crypto.createHmac("sha256", audioKey(h)).update(`${id}.${exp}`).digest("hex")
}

/** Signed, expiring path for a clip (append to PUBLIC_BASE_URL). */
export function clipPath(id: string, h?: SuiteHooks): string {
  const exp = nowOf(h) + TTL_MS
  return `/api/phone-suite/audio/${id}?exp=${exp}&sig=${sigOf(id, exp, h)}`
}

/** Constant-time check of a clip capability. */
export function verifyClipSig(id: string, exp: string | null, sig: string | null, h?: SuiteHooks): boolean {
  if (!/^[a-f0-9]{32}$/.test(id) || !exp || !/^\d{10,16}$/.test(exp) || !sig || !/^[a-f0-9]{64}$/.test(sig)) return false
  const e = Number(exp)
  if (e < nowOf(h)) return false
  const want = Buffer.from(sigOf(id, e, h), "hex")
  return crypto.timingSafeEqual(want, Buffer.from(sig, "hex"))
}
