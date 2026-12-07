#!/usr/bin/env node
/**
 * AURORA BLACK invite generator (CLI). Same store + crypto as lib/black-aurora/invites.ts:
 * hashed codes (HMAC-SHA256 with a hub-key subkey), hub-signed expiring link tokens, revoke.
 * Run on the hub host from the repo root (or set HUB_DATA_DIR / AURORA_HUB_KEY like the hub does).
 *
 *   node scripts/aurora/invite.mjs create [--purpose portal|operator] [--role owner|operator]
 *        [--label NAME] [--hours 168] [--max-uses 1] [--base http://127.0.0.1:3100] [--json]
 *   node scripts/aurora/invite.mjs list [--json]
 *   node scripts/aurora/invite.mjs revoke <id>
 *
 * The code and link are printed ONCE. Only the hash is stored.
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"

const argv = process.argv.slice(2)
const cmd = argv[0]
const flag = (k, d) => {
  const i = argv.indexOf(`--${k}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d
}
const has = (k) => argv.includes(`--${k}`)

const ROOT = process.cwd()
const auroraDir = path.join(process.env.HUB_DATA_DIR?.trim() || path.join(ROOT, "data"), "aurora-black")
const invitesFile = path.join(ROOT, "data", "black-aurora", "invites.json")
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function decodeKey(raw) {
  const t = String(raw || "").trim()
  if (!t || t.includes("placeholder")) return null
  if (/^[0-9a-fA-F]+$/.test(t) && t.length >= 64) return Buffer.from(t, "hex")
  const b = Buffer.from(t, "base64")
  return b.length >= 32 ? b : null
}
function hubKey() {
  const env = decodeKey(process.env.AURORA_HUB_KEY)
  if (env) return env
  const f = path.join(auroraDir, "hub.key")
  fs.mkdirSync(auroraDir, { recursive: true, mode: 0o700 })
  if (fs.existsSync(f)) {
    const k = decodeKey(fs.readFileSync(f, "utf8"))
    if (k) return k
  }
  const k = crypto.randomBytes(32)
  fs.writeFileSync(f, k.toString("hex") + "\n", { mode: 0o600 })
  return k
}
const subKey = (p) => crypto.createHmac("sha256", hubKey()).update(`aurora-black:${p}`).digest()
const mac = (p, d) => crypto.createHmac("sha256", subKey(p)).update(d).digest("base64url")
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "")

function readAll() {
  try {
    const r = JSON.parse(fs.readFileSync(invitesFile, "utf8"))
    return Array.isArray(r) ? r : []
  } catch {
    return []
  }
}
function writeAll(list) {
  fs.mkdirSync(path.dirname(invitesFile), { recursive: true, mode: 0o700 })
  fs.writeFileSync(invitesFile, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 })
  fs.chmodSync(invitesFile, 0o600)
}
function status(i) {
  if (i.revoked) return "revoked"
  if (i.expiresAt && Date.parse(i.expiresAt) < Date.now()) return "expired"
  if (i.uses >= i.maxUses) return "exhausted"
  return "active"
}

if (cmd === "create") {
  const purpose = flag("purpose", "portal") === "operator" ? "operator" : "portal"
  const role = flag("role", "operator") === "owner" ? "owner" : "operator"
  const label = String(flag("label", "invite")).slice(0, 120)
  const hours = Math.min(Math.max(Number(flag("hours", "168")) || 168, 0.01), 720)
  const maxUses = Math.max(1, Math.min(20, Number(flag("max-uses", "1")) || 1))
  const base = String(flag("base", "http://127.0.0.1:3100")).replace(/\/$/, "")
  const list = readAll()
  const bytes = crypto.randomBytes(8)
  let code = ""
  for (let i = 0; i < 8; i++) code += ALPHA[bytes[i] % ALPHA.length]
  let id = crypto.randomBytes(4).toString("hex")
  while (list.some((x) => x.id === id)) id = crypto.randomBytes(4).toString("hex")
  const expMs = Date.now() + hours * 3600_000
  const now = new Date().toISOString()
  list.push({
    code: id,
    id,
    codeHash: mac("invite-code", code),
    purpose,
    role: purpose === "operator" ? role : undefined,
    label,
    instructions:
      purpose === "operator"
        ? `Operator invite for ${label}.\nOpen the link on the hub host, choose a username and a strong password,\nthen scan the QR code with an authenticator app (RFC 6238 TOTP) and confirm a code.`
        : `Welcome, ${label}. Accept the tester waiver, download the bundle, verify its SHA-256, then open GETTING_STARTED/STARTHERE.md.`,
    createdAt: now,
    expiresAt: new Date(expMs).toISOString(),
    maxUses,
    uses: 0,
    revoked: false,
    downloadGrant: null,
    downloadGrantExpiresAt: null,
    downloads: 0,
    redeemedBy: null,
    redeemedAt: null,
    waiverAcceptedAt: null,
    audit: [{ at: now, action: "created", detail: `label=${label}; purpose=${purpose}; maxUses=${maxUses}; via=cli` }],
  })
  writeAll(list)
  const body = Buffer.from(JSON.stringify({ v: 1, id, c: code, p: purpose, exp: expMs })).toString("base64url")
  const token = `${body}.${mac("invite-token", body)}`
  const link = purpose === "operator" ? `${base}/boot?invite=${encodeURIComponent(token)}` : `${base}/black-aurora/drop/${encodeURIComponent(token)}`
  if (has("json")) console.log(JSON.stringify({ ok: true, id, code, token, link, purpose, expiresAt: new Date(expMs).toISOString() }))
  else {
    console.log(`AURORA BLACK ${purpose} invite ${id} (expires ${new Date(expMs).toISOString()}, max uses ${maxUses})`)
    console.log(`CODE (shown once): ${code}`)
    console.log(`LINK (shown once): ${link}`)
  }
} else if (cmd === "list") {
  const rows = readAll().map((i) => ({ id: i.id || i.code, purpose: i.purpose || "portal", label: i.label, status: status(i), uses: `${i.uses}/${i.maxUses}`, expiresAt: i.expiresAt, hashed: Boolean(i.codeHash) }))
  if (has("json")) console.log(JSON.stringify(rows))
  else console.table(rows)
} else if (cmd === "revoke") {
  const h = String(argv[1] || "").trim()
  const list = readAll()
  const inv = list.find((i) => (i.id && i.id === h.toLowerCase()) || (!i.codeHash && i.code === norm(h)) || (i.codeHash && i.codeHash === mac("invite-code", norm(h))))
  if (!inv) {
    console.error("not_found")
    process.exit(1)
  }
  inv.revoked = true
  inv.downloadGrant = null
  inv.downloadGrantExpiresAt = null
  inv.audit.push({ at: new Date().toISOString(), action: "revoked", detail: "via=cli" })
  writeAll(list)
  console.log(`revoked ${inv.id || inv.code}`)
} else {
  console.log("usage: node scripts/aurora/invite.mjs create|list|revoke  (see header)")
  process.exit(cmd ? 1 : 0)
}
