/**
 * AURORA BLACK — operator accounts for the hub boot/login gate.
 * Stored in <data>/aurora-black/operators.json (chmod 600, gitignored).
 *  - passwords: Argon2id PHC strings
 *  - TOTP secrets: AES-256-GCM sealed with a hub subkey
 *  - lockout after repeated failures; TOTP step replay refused
 */
import fs from "node:fs"
import path from "node:path"
import crypto from "node:crypto"
import { auroraDataDir, seal, unseal } from "./hub-key"
import { hashPassword, verifyPassword, checkPasswordPolicy } from "./password"
import { generateTotpSecret, verifyTotp, otpauthUrl } from "./totp"

export type Operator = {
  id: string
  username: string
  role: "owner" | "operator"
  passwordHash: string
  totpSealed: string
  totpConfirmed: boolean
  lastTotpStep: number | null
  createdAt: string
  lastLoginAt: string | null
  failed: number
  lockedUntil: string | null
  inviteId: string | null
}

export type OperatorPublic = Pick<Operator, "id" | "username" | "role" | "totpConfirmed" | "createdAt" | "lastLoginAt"> & {
  locked: boolean
}

const MAX_FAILS = 5
const LOCK_MINUTES = 15
const TOTP_PURPOSE = "operator-totp"

function file(): string {
  return path.join(auroraDataDir(), "operators.json")
}

function readAll(): Operator[] {
  try {
    const f = file()
    if (!fs.existsSync(f)) return []
    const raw = JSON.parse(fs.readFileSync(f, "utf8"))
    return Array.isArray(raw) ? (raw as Operator[]) : []
  } catch {
    return []
  }
}

function writeAll(list: Operator[]): void {
  fs.mkdirSync(auroraDataDir(), { recursive: true, mode: 0o700 })
  fs.writeFileSync(file(), JSON.stringify(list, null, 2) + "\n", { mode: 0o600 })
  try {
    fs.chmodSync(file(), 0o600)
  } catch {
    /* best effort */
  }
}

function toPublic(o: Operator): OperatorPublic {
  return {
    id: o.id,
    username: o.username,
    role: o.role,
    totpConfirmed: o.totpConfirmed,
    createdAt: o.createdAt,
    lastLoginAt: o.lastLoginAt,
    locked: Boolean(o.lockedUntil && Date.parse(o.lockedUntil) > Date.now()),
  }
}

export function normalizeUsername(u: string): string {
  return String(u || "").trim().toLowerCase()
}

export function validUsername(u: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(normalizeUsername(u))
}

export function listOperators(): OperatorPublic[] {
  return readAll().map(toPublic)
}

export function hasConfirmedOperator(): boolean {
  return readAll().some((o) => o.totpConfirmed)
}

export function getOperator(id: string): OperatorPublic | null {
  const o = readAll().find((x) => x.id === id)
  return o ? toPublic(o) : null
}

/**
 * Step 1 of enrollment (the invite has already been verified + consumed by the caller).
 * Creates an unconfirmed operator and returns the TOTP secret ONCE for QR display.
 */
export async function beginEnrollment(input: {
  username: string
  password: string
  role: "owner" | "operator"
  inviteId: string | null
}): Promise<
  | { ok: true; operator: OperatorPublic; secret: string; otpauth: string }
  | { ok: false; error: string; problems?: string[] }
> {
  const username = normalizeUsername(input.username)
  if (!validUsername(username)) return { ok: false, error: "invalid_username", problems: ["3–32 chars: a-z 0-9 . _ -"] }
  const policy = checkPasswordPolicy(input.password, username)
  if (!policy.ok) return { ok: false, error: "weak_password", problems: policy.problems }
  const list = readAll()
  const existing = list.find((o) => o.username === username)
  if (existing && existing.totpConfirmed) return { ok: false, error: "username_taken" }
  const secret = generateTotpSecret()
  const op: Operator = {
    id: existing?.id || crypto.randomBytes(8).toString("hex"),
    username,
    role: input.role,
    passwordHash: await hashPassword(input.password),
    totpSealed: seal(TOTP_PURPOSE, secret),
    totpConfirmed: false,
    lastTotpStep: null,
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
    failed: 0,
    lockedUntil: null,
    inviteId: input.inviteId,
  }
  const next = list.filter((o) => o.username !== username)
  next.push(op)
  writeAll(next)
  return { ok: true, operator: toPublic(op), secret, otpauth: otpauthUrl(secret, username) }
}

/** Step 2: confirm the authenticator by checking one TOTP code. */
export function confirmEnrollment(operatorId: string, code: string): { ok: true; operator: OperatorPublic } | { ok: false; error: string } {
  const list = readAll()
  const op = list.find((o) => o.id === operatorId)
  if (!op) return { ok: false, error: "not_found" }
  if (op.totpConfirmed) return { ok: false, error: "already_confirmed" }
  const secret = unseal(TOTP_PURPOSE, op.totpSealed)
  if (!secret) return { ok: false, error: "totp_unreadable" }
  const step = verifyTotp(secret, code, { lastStep: op.lastTotpStep })
  if (step == null) return { ok: false, error: "bad_code" }
  op.totpConfirmed = true
  op.lastTotpStep = step
  op.lastLoginAt = new Date().toISOString()
  writeAll(list)
  return { ok: true, operator: toPublic(op) }
}

/** Full login: username + password + TOTP. Generic error to avoid user enumeration. */
export async function login(
  username: string,
  password: string,
  code: string,
): Promise<{ ok: true; operator: OperatorPublic } | { ok: false; error: "invalid_credentials" | "locked" }> {
  const list = readAll()
  const u = normalizeUsername(username)
  const op = list.find((o) => o.username === u && o.totpConfirmed)
  if (!op) {
    // Spend comparable time so a missing user is not distinguishable by latency.
    await verifyPassword(password, "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")
    return { ok: false, error: "invalid_credentials" }
  }
  if (op.lockedUntil && Date.parse(op.lockedUntil) > Date.now()) return { ok: false, error: "locked" }
  const pwOk = await verifyPassword(password, op.passwordHash)
  const secret = unseal(TOTP_PURPOSE, op.totpSealed)
  const step = pwOk && secret ? verifyTotp(secret, code, { lastStep: op.lastTotpStep }) : null
  if (!pwOk || step == null) {
    op.failed += 1
    if (op.failed >= MAX_FAILS) {
      op.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString()
      op.failed = 0
    }
    writeAll(list)
    return { ok: false, error: "invalid_credentials" }
  }
  op.failed = 0
  op.lockedUntil = null
  op.lastTotpStep = step
  op.lastLoginAt = new Date().toISOString()
  writeAll(list)
  return { ok: true, operator: toPublic(op) }
}

export function __operatorsFile(): string {
  return file()
}
export function __resetOperatorsForTests(): void {
  writeAll([])
}
