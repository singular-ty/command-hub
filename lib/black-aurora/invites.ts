/**
 * Black Aurora Labs — invite store (AURORA BLACK v2).
 * File-backed under data/black-aurora/invites.json (gitignored via /data/*), chmod 600.
 *
 *  - Codes are hashed: only HMAC-SHA256(hub key, code) is stored (v2 entries). Legacy v1 entries
 *    with a plaintext code keep working until they expire / are revoked.
 *  - Links are hub-signed: token = base64url({v,id,c,p,exp}).HMAC(hub key). A tampered or expired
 *    token is refused before the store is even consulted.
 *  - Single-use (default), expiry and revoke are enforced server-side.
 */

import fs from "fs"
import path from "path"
import { randomBytes, createHash } from "crypto"
import type { Invite, InviteAuditEvent, InvitePublicView, InvitePurpose, VerifyResult } from "./types"
import { getBlackAuroraMode, PUBLIC_REPO_HONESTY } from "./mode"
import { hmac, safeEqual, signPayload, verifyPayload } from "@/lib/aurora/hub-key"

const DIR = path.join(process.cwd(), "data", "black-aurora")
const FILE = path.join(DIR, "invites.json")

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789" // no 0/O/1/I
const CODE_LENGTH = 8
const TOKEN_PURPOSE = "invite-token"

function ensure(): void {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
}

function readAll(): Invite[] {
  try {
    if (!fs.existsSync(FILE)) return []
    const raw = JSON.parse(fs.readFileSync(FILE, "utf8"))
    return Array.isArray(raw) ? (raw as Invite[]) : []
  } catch {
    return []
  }
}

function writeAll(list: Invite[]): void {
  ensure()
  fs.writeFileSync(FILE, JSON.stringify(list, null, 2) + "\n", { mode: 0o600 })
  try {
    fs.chmodSync(FILE, 0o600)
  } catch {
    /* best effort */
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

function generateCode(len = CODE_LENGTH): string {
  const bytes = randomBytes(len)
  let out = ""
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length]
  }
  return out
}

function generateGrant(): string {
  return randomBytes(24).toString("base64url")
}

function normalizeCode(input: string): string {
  return String(input || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
}

export function hashInviteCode(code: string): string {
  return hmac("invite-code", normalizeCode(code))
}

function statusOf(inv: Invite): InvitePublicView["status"] {
  if (inv.revoked) return "revoked"
  if (inv.expiresAt && Date.parse(inv.expiresAt) < Date.now()) return "expired"
  if (inv.uses >= inv.maxUses) return "exhausted"
  return "active"
}

function toPublic(inv: Invite): InvitePublicView {
  return {
    code: inv.id || inv.code,
    id: inv.id || inv.code,
    purpose: inv.purpose || "portal",
    role: inv.role || null,
    hashed: Boolean(inv.codeHash),
    label: inv.label,
    instructions: inv.instructions,
    expiresAt: inv.expiresAt,
    maxUses: inv.maxUses,
    uses: inv.uses,
    revoked: inv.revoked,
    downloads: inv.downloads,
    redeemedBy: inv.redeemedBy,
    redeemedAt: inv.redeemedAt,
    status: statusOf(inv),
  }
}

function pushAudit(inv: Invite, action: InviteAuditEvent["action"], detail?: string): void {
  inv.audit.push({ at: nowIso(), action, detail })
  if (inv.audit.length > 50) inv.audit = inv.audit.slice(-50)
}

/** Find by secret code (hash compare for v2, plaintext for legacy). */
function findByCode(list: Invite[], code: string): Invite | undefined {
  const c = normalizeCode(code)
  if (!c) return undefined
  const h = hashInviteCode(c)
  return list.find((i) => (i.codeHash ? safeEqual(i.codeHash, h) : i.code === c))
}

/** Find by public id / legacy code (admin actions). */
function findByHandle(list: Invite[], handle: string): Invite | undefined {
  const raw = String(handle || "").trim()
  const lower = raw.toLowerCase()
  return list.find((i) => (i.id && i.id === lower) || (!i.codeHash && i.code === normalizeCode(raw)))
}

// ---------------- signed tokens ----------------

type TokenBody = { v: 1; id: string; c: string; p: InvitePurpose; exp: number }

/** Build the hub-signed link token for an invite (only possible at creation, when the code is known). */
export function signInviteToken(id: string, code: string, purpose: InvitePurpose, expMs: number): string {
  return signPayload(TOKEN_PURPOSE, { v: 1, id, c: normalizeCode(code), p: purpose, exp: expMs })
}

/** Resolve user input (raw code or signed token) to a secret code. Rejects tampered/expired tokens. */
export function resolveInviteInput(input: string): { ok: true; code: string; purpose?: InvitePurpose } | { ok: false; reason: "invalid" | "expired" } {
  const s = String(input || "").trim()
  if (s.includes(".")) {
    const body = verifyPayload<TokenBody>(TOKEN_PURPOSE, s)
    if (!body || body.v !== 1 || !body.c) return { ok: false, reason: "invalid" }
    return { ok: true, code: body.c, purpose: body.p }
  }
  const c = normalizeCode(s)
  if (c.length < 6) return { ok: false, reason: "invalid" }
  return { ok: true, code: c }
}

export function listInvites(): InvitePublicView[] {
  return readAll()
    .map(toPublic)
    .sort((a, b) => (b.redeemedAt || "").localeCompare(a.redeemedAt || "") || b.code.localeCompare(a.code))
}

/** Admin-only: full records including audit (never the code, hash or grant). */
export function listInvitesDetailed(): Array<InvitePublicView & { audit: InviteAuditEvent[]; hasGrant: boolean }> {
  return readAll()
    .map((inv) => ({
      ...toPublic(inv),
      audit: inv.audit,
      hasGrant: Boolean(inv.downloadGrant),
    }))
    .sort((a, b) => b.code.localeCompare(a.code))
}

export function createInvite(input: {
  label?: string
  instructions?: string
  expiresInHours?: number | null
  maxUses?: number
  code?: string
  purpose?: InvitePurpose
  role?: "owner" | "operator"
}): { ok: true; invite: InvitePublicView; code: string; token: string; id: string } | { ok: false; error: string } {
  const label = String(input.label || "invite").trim().slice(0, 120) || "invite"
  const purpose: InvitePurpose = input.purpose === "operator" ? "operator" : "portal"
  const instructions =
    String(input.instructions || "").trim().slice(0, 8000) ||
    (purpose === "operator" ? operatorInstructions(label) : defaultInstructions(label))
  const maxUses = Math.max(1, Math.min(20, Number(input.maxUses) || 1))
  // Every v2 invite expires. Default 7 days, hard cap 30 days.
  const hours =
    input.expiresInHours != null && Number(input.expiresInHours) > 0
      ? Math.min(Number(input.expiresInHours), 24 * 30)
      : 168
  const expMs = Date.now() + hours * 3600_000
  const expiresAt = new Date(expMs).toISOString()

  let code = input.code ? normalizeCode(input.code) : ""
  if (code && (code.length < 6 || code.length > 16)) {
    return { ok: false, error: "code must be 6–16 alphanumeric chars" }
  }

  const list = readAll()
  if (code && findByCode(list, code)) {
    return { ok: false, error: "code already exists" }
  }
  if (!code) {
    for (let attempt = 0; attempt < 12; attempt++) {
      code = generateCode()
      if (!findByCode(list, code)) break
    }
  }
  let id = randomBytes(4).toString("hex")
  while (list.some((i) => i.id === id)) id = randomBytes(4).toString("hex")

  const inv: Invite = {
    code: id,
    id,
    codeHash: hashInviteCode(code),
    purpose,
    role: purpose === "operator" ? (input.role === "owner" ? "owner" : "operator") : undefined,
    label,
    instructions,
    createdAt: nowIso(),
    expiresAt,
    maxUses,
    uses: 0,
    revoked: false,
    downloadGrant: null,
    downloadGrantExpiresAt: null,
    downloads: 0,
    redeemedBy: null,
    redeemedAt: null,
    waiverAcceptedAt: null,
    audit: [],
  }
  pushAudit(inv, "created", `label=${label}; purpose=${purpose}; maxUses=${maxUses}`)
  list.push(inv)
  writeAll(list)
  return { ok: true, invite: toPublic(inv), code, id, token: signInviteToken(id, code, purpose, expMs) }
}

/** Revoke by public id, legacy code, or the secret code itself. */
export function revokeInvite(handleOrCode: string): { ok: true; invite: InvitePublicView } | { ok: false; error: string } {
  const list = readAll()
  const inv = findByHandle(list, handleOrCode) || findByCode(list, handleOrCode)
  if (!inv) return { ok: false, error: "not_found" }
  inv.revoked = true
  inv.downloadGrant = null
  inv.downloadGrantExpiresAt = null
  pushAudit(inv, "revoked")
  writeAll(list)
  return { ok: true, invite: toPublic(inv) }
}

/**
 * Verify a code or signed token: enforces not-found / revoked / expired / exhausted.
 * On success: increments uses, issues a short-lived downloadGrant, records redemption.
 */
export function verifyInvite(
  codeOrToken: string,
  opts?: { redeemedBy?: string; purpose?: InvitePurpose; waiverAccepted?: boolean },
): VerifyResult {
  const r = resolveInviteInput(codeOrToken)
  if (!r.ok) return { ok: false, error: r.reason === "expired" ? "token expired" : "invalid code", reason: r.reason === "expired" ? "expired" : "invalid" }

  const list = readAll()
  const inv = findByCode(list, r.code)
  if (!inv) return { ok: false, error: "token not recognized", reason: "not_found" }
  const purpose = inv.purpose || "portal"
  if (opts?.purpose && opts.purpose !== purpose) {
    return { ok: false, error: "invite is not valid for this step", reason: "wrong_purpose" }
  }

  if (inv.revoked) {
    pushAudit(inv, "denied", "revoked")
    writeAll(list)
    return { ok: false, error: "token revoked", reason: "revoked" }
  }
  if (inv.expiresAt && Date.parse(inv.expiresAt) < Date.now()) {
    pushAudit(inv, "denied", "expired")
    writeAll(list)
    return { ok: false, error: "token expired", reason: "expired" }
  }
  if (inv.uses >= inv.maxUses) {
    pushAudit(inv, "denied", "exhausted")
    writeAll(list)
    return { ok: false, error: "token already used", reason: "exhausted" }
  }

  inv.uses += 1
  inv.redeemedBy = String(opts?.redeemedBy || inv.label || "redeemer").slice(0, 120)
  inv.redeemedAt = nowIso()
  if (opts?.waiverAccepted) inv.waiverAcceptedAt = nowIso()
  inv.downloadGrant = generateGrant()
  inv.downloadGrantExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString()
  pushAudit(inv, purpose === "operator" ? "enrolled" : "verified", `uses=${inv.uses}/${inv.maxUses}`)
  writeAll(list)

  return {
    ok: true,
    code: inv.id || inv.code,
    label: inv.label,
    instructions: inv.instructions,
    downloadGrant: inv.downloadGrant,
    mode: getBlackAuroraMode(),
    honesty: PUBLIC_REPO_HONESTY,
    purpose,
  }
}

/**
 * Consume a download grant. Returns the invite if the grant is valid.
 * Increments downloads; clears grant after use (one download per verify).
 */
export function consumeDownloadGrant(
  grant: string,
): { ok: true; invite: Invite } | { ok: false; error: string; reason: string } {
  const g = String(grant || "").trim()
  if (!g) return { ok: false, error: "missing grant", reason: "invalid" }

  const list = readAll()
  const inv = list.find((i) => i.downloadGrant && safeEqual(i.downloadGrant, g))
  if (!inv) return { ok: false, error: "grant not recognized", reason: "not_found" }
  if (inv.revoked) return { ok: false, error: "token revoked", reason: "revoked" }
  if ((inv.purpose || "portal") !== "portal") return { ok: false, error: "grant is not a download grant", reason: "wrong_purpose" }
  if (inv.downloadGrantExpiresAt && Date.parse(inv.downloadGrantExpiresAt) < Date.now()) {
    inv.downloadGrant = null
    inv.downloadGrantExpiresAt = null
    pushAudit(inv, "denied", "grant_expired")
    writeAll(list)
    return { ok: false, error: "download grant expired — re-verify", reason: "expired" }
  }

  inv.downloads += 1
  inv.downloadGrant = null
  inv.downloadGrantExpiresAt = null
  pushAudit(inv, "downloaded", `downloads=${inv.downloads}`)
  writeAll(list)
  return { ok: true, invite: inv }
}

/** Test/helper: peek without mutating (used by tests + drop page soft-check). */
export function peekInvite(code: string): InvitePublicView | null {
  const r = resolveInviteInput(code)
  if (!r.ok) return null
  const inv = findByCode(readAll(), r.code)
  return inv ? toPublic(inv) : null
}

/** Soft validity check without consuming a use (for /drop/[token] preview). */
export function softCheck(code: string): {
  ok: boolean
  reason?: string
  invite?: InvitePublicView
} {
  const r = resolveInviteInput(code)
  if (!r.ok) return { ok: false, reason: r.reason }
  const inv = findByCode(readAll(), r.code)
  if (!inv) return { ok: false, reason: "not_found" }
  const st = statusOf(inv)
  if (st !== "active") return { ok: false, reason: st, invite: toPublic(inv) }
  return { ok: true, invite: toPublic(inv) }
}

export function defaultInstructions(label: string): string {
  return [
    `Welcome, ${label}.`,
    "",
    "You have been invited to the AURORA BLACK command hub (Black Aurora Labs portal).",
    "",
    "1. Accept the tester waiver, then download the gated source bundle (git bundle or tarball).",
    "2. Check the SHA-256 shown on screen against the downloaded file.",
    "3. Extract / clone from the bundle on your machine:",
    "     git clone command-hub.bundle aurora-black",
    "     # or: tar -xzf command-hub.tar.gz",
    "4. Open GETTING_STARTED/STARTHERE.md inside the tree and run the prereq scan.",
    "5. Send changes back as a git bundle (scripts/aurora/contrib-bundle.sh), never as a push.",
    "6. This invite is single-use by default. Do not share the code.",
    "",
    "Honesty: a public GitHub repo cannot be locked behind a code for `git clone`.",
    "This portal gates a server-side bundle download. True clone-gating requires a private repo.",
  ].join("\n")
}

export function operatorInstructions(label: string): string {
  return [
    `Operator invite for ${label}.`,
    "Open the link on the hub host, choose a username and a strong password,",
    "then scan the QR code with an authenticator app (RFC 6238 TOTP) and confirm a code.",
  ].join("\n")
}

/** Hash an IP for audit (no raw IP stored). */
export function hashIp(ip: string | null): string | undefined {
  if (!ip) return undefined
  return createHash("sha256").update(ip).digest("hex").slice(0, 16)
}

/** Exposed for tests — wipe store. */
export function __resetInvitesForTests(): void {
  ensure()
  writeAll([])
}

export function __invitesFilePath(): string {
  return FILE
}

export { normalizeCode, CODE_LENGTH }
