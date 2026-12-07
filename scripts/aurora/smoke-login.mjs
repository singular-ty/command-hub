#!/usr/bin/env node
/**
 * Test-instance helper: mints a one-time operator invite (CLI), enrolls a throwaway operator with a
 * random strong password, confirms TOTP by computing the RFC 6238 code from the returned secret,
 * and prints ONLY the session cookie line (for route-smoke). Use against a test instance, not :3100.
 *   node scripts/aurora/smoke-login.mjs http://127.0.0.1:3200
 */
import crypto from "node:crypto"
import { execFileSync } from "node:child_process"

const BASE = (process.argv[2] || "http://127.0.0.1:3200").replace(/\/$/, "")
if (/:3100\b/.test(BASE)) {
  console.error("refusing to enroll a smoke operator on the live :3100 hub")
  process.exit(1)
}
const inv = JSON.parse(execFileSync("node", ["scripts/aurora/invite.mjs", "create", "--purpose", "operator", "--role", "operator", "--label", "smoke-test", "--hours", "1", "--json"], { encoding: "utf8" }))
const username = `smoke-${crypto.randomBytes(3).toString("hex")}`
const password = `Sm0ke!${crypto.randomBytes(12).toString("base64url")}#Aa9`
const post = (p, b, cookie) => fetch(BASE + p, { method: "POST", headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(b) })
const r1 = await post("/api/aurora/auth/enroll", { invite: inv.token, username, password })
const d1 = await r1.json()
if (!d1.ok) {
  console.error("enroll failed", r1.status, d1.error, d1.reason || "")
  process.exit(1)
}
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
let bits = 0, val = 0
const bytes = []
for (const ch of d1.secret) {
  val = (val << 5) | B32.indexOf(ch)
  bits += 5
  if (bits >= 8) {
    bytes.push((val >>> (bits - 8)) & 255)
    bits -= 8
  }
}
const msg = Buffer.alloc(8)
msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
const h = crypto.createHmac("sha1", Buffer.from(bytes)).update(msg).digest()
const o = h[h.length - 1] & 15
const code = String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, "0")
const r2 = await post("/api/aurora/auth/enroll/confirm", { enrollToken: d1.enrollToken, code })
const d2 = await r2.json()
if (!d2.ok) {
  console.error("confirm failed", r2.status, d2.error)
  process.exit(1)
}
const sc = r2.headers.get("set-cookie") || ""
const cookie = sc.split(";")[0]
console.log(cookie)
console.error(`enrolled ${username} (smoke operator on ${BASE})`)
