/**
 * Password hashing: Argon2id (RFC 9106) via @noble/hashes (pure JS, no native build).
 * Parameters follow the OWASP 2024 minimum (m=19 MiB, t=2, p=1). Encoded in the PHC string format.
 */
import crypto from "node:crypto"
import { argon2idAsync } from "@noble/hashes/argon2.js"

const DEFAULTS = { m: 19456, t: 2, p: 1, dkLen: 32 }

export async function hashPassword(password: string, params = DEFAULTS): Promise<string> {
  const salt = crypto.randomBytes(16)
  const out = await argon2idAsync(new TextEncoder().encode(password), salt, {
    m: params.m,
    t: params.t,
    p: params.p,
    dkLen: params.dkLen,
  })
  const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64").replace(/=+$/, "")
  return `$argon2id$v=19$m=${params.m},t=${params.t},p=${params.p}$${b64(salt)}$${b64(out)}`
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(String(encoded || ""))
  if (!m) return false
  const [, mm, tt, pp, saltB64, hashB64] = m
  const expected = Buffer.from(hashB64!, "base64")
  const got = await argon2idAsync(new TextEncoder().encode(password), Buffer.from(saltB64!, "base64"), {
    m: Number(mm),
    t: Number(tt),
    p: Number(pp),
    dkLen: expected.length,
  })
  return expected.length === got.length && crypto.timingSafeEqual(expected, Buffer.from(got))
}

export type PasswordCheck = { ok: true } | { ok: false; problems: string[] }

/** Complexity policy for operator logins. */
export function checkPasswordPolicy(password: string, username = ""): PasswordCheck {
  const p = String(password || "")
  const problems: string[] = []
  if (p.length < 14) problems.push("at least 14 characters")
  if (p.length > 256) problems.push("at most 256 characters")
  if (!/[a-z]/.test(p)) problems.push("a lowercase letter")
  if (!/[A-Z]/.test(p)) problems.push("an uppercase letter")
  if (!/[0-9]/.test(p)) problems.push("a digit")
  if (!/[^A-Za-z0-9]/.test(p)) problems.push("a symbol")
  if (/(.)\1\1\1/.test(p)) problems.push("no character repeated 4+ times in a row")
  if (username && p.toLowerCase().includes(username.toLowerCase())) problems.push("must not contain the username")
  return problems.length ? { ok: false, problems } : { ok: true }
}
