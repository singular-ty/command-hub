/**
 * AURORA BLACK — hub signing key.
 * Signs invite tokens and session cookies and encrypts TOTP secrets at rest.
 *
 * Resolution order:
 *   1. AURORA_HUB_KEY env (hex or base64, >= 32 bytes decoded)
 *   2. <HUB_DATA_DIR | cwd/data>/aurora-black/hub.key  (generated on first use, chmod 600)
 * The key never leaves the host and is never returned in a response.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

let cached: { key: Buffer; source: "env" | "file" } | null = null

export function auroraDataDir(): string {
  const base = process.env.HUB_DATA_DIR?.trim() || path.join(process.cwd(), "data")
  return path.join(base, "aurora-black")
}

function decodeKey(raw: string): Buffer | null {
  const t = raw.trim()
  if (!t || t.includes("placeholder")) return null
  if (/^[0-9a-fA-F]+$/.test(t) && t.length >= 64) return Buffer.from(t, "hex")
  try {
    const b = Buffer.from(t, "base64")
    if (b.length >= 32) return b
  } catch {
    /* fallthrough */
  }
  return null
}

export function getHubKey(): Buffer {
  if (cached) return cached.key
  const env = process.env.AURORA_HUB_KEY ? decodeKey(process.env.AURORA_HUB_KEY) : null
  if (env) {
    cached = { key: env, source: "env" }
    return env
  }
  const dir = auroraDataDir()
  const file = path.join(dir, "hub.key")
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  if (fs.existsSync(file)) {
    const k = decodeKey(fs.readFileSync(file, "utf8"))
    if (k) {
      cached = { key: k, source: "file" }
      return k
    }
  }
  const fresh = crypto.randomBytes(32)
  fs.writeFileSync(file, fresh.toString("hex") + "\n", { mode: 0o600, flag: "w" })
  cached = { key: fresh, source: "file" }
  return fresh
}

export function hubKeySource(): "env" | "file" {
  getHubKey()
  return cached!.source
}

/** Domain-separated subkey so one purpose's MAC can never be replayed as another's. */
export function subKey(purpose: string): Buffer {
  return crypto.createHmac("sha256", getHubKey()).update(`aurora-black:${purpose}`).digest()
}

export function hmac(purpose: string, data: string): string {
  return crypto.createHmac("sha256", subKey(purpose)).update(data).digest("base64url")
}

export function safeEqual(a: string, b: string): boolean {
  const da = crypto.createHash("sha256").update(a).digest()
  const db = crypto.createHash("sha256").update(b).digest()
  return crypto.timingSafeEqual(da, db) && a.length === b.length
}

/** Sign a JSON payload: base64url(json).mac */
export function signPayload(purpose: string, payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url")
  return `${body}.${hmac(purpose, body)}`
}

export function verifyPayload<T = Record<string, unknown>>(purpose: string, token: string): T | null {
  const s = String(token || "").trim()
  const dot = s.lastIndexOf(".")
  if (dot <= 0) return null
  const body = s.slice(0, dot)
  const mac = s.slice(dot + 1)
  if (!safeEqual(mac, hmac(purpose, body))) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number }
    if (typeof parsed.exp === "number" && parsed.exp < Date.now()) return null
    return parsed
  } catch {
    return null
  }
}

/** AES-256-GCM seal with a hub subkey (used for TOTP secrets at rest). */
export function seal(purpose: string, plaintext: string): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv("aes-256-gcm", subKey(`seal:${purpose}`), iv)
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()])
  const tag = c.getAuthTag()
  return `v1.${iv.toString("base64url")}.${ct.toString("base64url")}.${tag.toString("base64url")}`
}

export function unseal(purpose: string, sealed: string): string | null {
  const parts = String(sealed || "").split(".")
  if (parts.length !== 4 || parts[0] !== "v1") return null
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", subKey(`seal:${purpose}`), Buffer.from(parts[1]!, "base64url"))
    d.setAuthTag(Buffer.from(parts[3]!, "base64url"))
    return Buffer.concat([d.update(Buffer.from(parts[2]!, "base64url")), d.final()]).toString("utf8")
  } catch {
    return null
  }
}

/** Tests only. */
export function __resetHubKeyCache(): void {
  cached = null
}
