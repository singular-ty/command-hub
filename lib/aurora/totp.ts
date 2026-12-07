/**
 * RFC 6238 TOTP (HMAC-SHA1, 30 s step, 6 digits) + RFC 4648 base32.
 * Verified against the RFC 6238 Appendix B test vectors in tests/aurora-auth.test.ts.
 */
import crypto from "node:crypto"

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

export function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, "")
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export function generateTotpSecret(bytes = 20): string {
  return base32Encode(crypto.randomBytes(bytes))
}

export function hotp(key: Buffer, counter: number, digits = 6, algo: "sha1" | "sha256" | "sha512" = "sha1"): string {
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(counter))
  const h = crypto.createHmac(algo, key).update(msg).digest()
  const off = h[h.length - 1]! & 0x0f
  const bin = ((h[off]! & 0x7f) << 24) | (h[off + 1]! << 16) | (h[off + 2]! << 8) | h[off + 3]!
  return String(bin % 10 ** digits).padStart(digits, "0")
}

export function totpAt(secretB32: string, timeMs: number, step = 30, digits = 6): string {
  return hotp(base32Decode(secretB32), Math.floor(timeMs / 1000 / step), digits)
}

/**
 * Verify a code within +/- `window` steps. Returns the matched step (for replay protection)
 * or null. Pass `notAfterStep` = last accepted step to refuse re-use of the same code.
 */
export function verifyTotp(
  secretB32: string,
  code: string,
  opts: { nowMs?: number; window?: number; step?: number; lastStep?: number | null } = {},
): number | null {
  const c = String(code || "").replace(/\s+/g, "")
  if (!/^\d{6}$/.test(c)) return null
  const now = opts.nowMs ?? Date.now()
  const step = opts.step ?? 30
  const win = opts.window ?? 1
  const key = base32Decode(secretB32)
  const cur = Math.floor(now / 1000 / step)
  for (let d = -win; d <= win; d++) {
    const s = cur + d
    if (opts.lastStep != null && s <= opts.lastStep) continue
    const expected = hotp(key, s)
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(c))) return s
  }
  return null
}

export function otpauthUrl(secretB32: string, account: string, issuer = "AURORA BLACK"): string {
  const label = encodeURIComponent(`${issuer}:${account}`)
  const q = new URLSearchParams({ secret: secretB32, issuer, algorithm: "SHA1", digits: "6", period: "30" })
  return `otpauth://totp/${label}?${q.toString()}`
}
