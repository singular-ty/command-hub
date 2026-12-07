import { afterAll, beforeAll, describe, expect, it } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { execFileSync } from "child_process"

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "aurora-auth-"))
process.env.HUB_DATA_DIR = TMP
delete process.env.AURORA_HUB_KEY

import { base32Encode, hotp, totpAt, verifyTotp, otpauthUrl, generateTotpSecret } from "@/lib/aurora/totp"
import { hashPassword, verifyPassword, checkPasswordPolicy } from "@/lib/aurora/password"
import { createSessionToken, verifySessionToken, isBootExempt, readCookie } from "@/lib/aurora/session"
import { __resetHubKeyCache, seal, unseal, signPayload, verifyPayload } from "@/lib/aurora/hub-key"
import { beginEnrollment, confirmEnrollment, login, __resetOperatorsForTests, __operatorsFile } from "@/lib/aurora/operators"
import { __resetInvitesForTests, __invitesFilePath, createInvite, verifyInvite, peekInvite, revokeInvite, softCheck } from "@/lib/black-aurora/invites"

beforeAll(() => {
  __resetHubKeyCache()
  __resetOperatorsForTests()
  __resetInvitesForTests()
})
afterAll(() => {
  __resetInvitesForTests()
  fs.rmSync(TMP, { recursive: true, force: true })
})

describe("RFC 6238 TOTP", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"))
  it.each([
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ])("SHA1 vector T=%s", (t, code) => {
    expect(totpAt(secret, Number(t) * 1000, 30, 8)).toBe(code)
  })
  it("RFC 4226 HOTP vectors", () => {
    const k = Buffer.from("12345678901234567890")
    expect([0, 1, 2, 9].map((c) => hotp(k, c))).toEqual(["755224", "287082", "359152", "520489"])
  })
  it("verifies within window and refuses replay of the same step", () => {
    const s = generateTotpSecret()
    const now = Date.now()
    const code = totpAt(s, now)
    const step = verifyTotp(s, code, { nowMs: now })
    expect(step).not.toBeNull()
    expect(verifyTotp(s, code, { nowMs: now, lastStep: step })).toBeNull()
    expect(verifyTotp(s, "000000", { nowMs: now, window: 0 }) === null || code === "000000").toBe(true)
  })
  it("builds an otpauth URL", () => {
    expect(otpauthUrl("ABC", "op")).toMatch(/^otpauth:\/\/totp\/AURORA%20BLACK%3Aop\?secret=ABC/)
  })
})

describe("Argon2id password hashing + policy", () => {
  it("hashes in PHC format and verifies", async () => {
    const h = await hashPassword("Correct-Horse-9-Battery!", { m: 1024, t: 1, p: 1, dkLen: 32 })
    expect(h).toMatch(/^\$argon2id\$v=19\$m=1024,t=1,p=1\$/)
    expect(await verifyPassword("Correct-Horse-9-Battery!", h)).toBe(true)
    expect(await verifyPassword("wrong", h)).toBe(false)
  })
  it("enforces complexity", () => {
    expect(checkPasswordPolicy("short").ok).toBe(false)
    expect(checkPasswordPolicy("alllowercaseletters1!").ok).toBe(false)
    expect(checkPasswordPolicy("Operator-alpha-2026!", "alpha").ok).toBe(false)
    expect(checkPasswordPolicy("Gr4nite!Harbor-Lantern").ok).toBe(true)
  })
})

describe("hub key: signing + sealing", () => {
  it("rejects tampered and expired payloads", () => {
    const t = signPayload("x", { a: 1, exp: Date.now() + 1000 })
    expect(verifyPayload("x", t)).toMatchObject({ a: 1 })
    expect(verifyPayload("y", t)).toBeNull()
    expect(verifyPayload("x", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBeNull()
    expect(verifyPayload("x", signPayload("x", { exp: Date.now() - 1 }))).toBeNull()
  })
  it("seals and unseals", () => {
    const s = seal("p", "secret")
    expect(s).not.toContain("secret")
    expect(unseal("p", s)).toBe("secret")
    expect(unseal("q", s)).toBeNull()
  })
  it("key file is chmod 600", () => {
    const st = fs.statSync(path.join(TMP, "aurora-black", "hub.key"))
    expect(st.mode & 0o777).toBe(0o600)
  })
})

describe("session cookie", () => {
  it("round-trips and rejects tampering", () => {
    const t = createSessionToken({ id: "abc", username: "op", role: "owner" })
    expect(verifySessionToken(t)?.u).toBe("op")
    expect(verifySessionToken(t + "x")).toBeNull()
    expect(readCookie(`a=1; aurora_session=${encodeURIComponent(t)}`)).toBe(t)
  })
  it("exempts only boot, portal (not admin), api and assets", () => {
    expect(isBootExempt("/boot")).toBe(true)
    expect(isBootExempt("/black-aurora/verify")).toBe(true)
    expect(isBootExempt("/black-aurora/admin")).toBe(false)
    expect(isBootExempt("/api/x")).toBe(true)
    expect(isBootExempt("/")).toBe(false)
    expect(isBootExempt("/offsec/android-lab")).toBe(false)
  })
})

describe("invites v2: hashed, signed, expiring, revocable", () => {
  it("never stores the code; token verifies; tampered token refused", () => {
    const r = createInvite({ label: "tester", purpose: "portal" })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const raw = fs.readFileSync(__invitesFilePath(), "utf8")
    expect(raw).not.toContain(r.code)
    expect(raw).not.toContain(r.token)
    expect(fs.statSync(__invitesFilePath()).mode & 0o777).toBe(0o600)
    expect(softCheck(r.token).ok).toBe(true)
    const bad = r.token.slice(0, -3) + (r.token.endsWith("A") ? "BBB" : "AAA")
    expect(softCheck(bad).ok).toBe(false)
    const v = verifyInvite(r.token, { waiverAccepted: true })
    expect(v.ok).toBe(true)
    expect(verifyInvite(r.code).ok).toBe(false) // single use
  })
  it("every invite expires (default 7 days) and purpose is enforced", () => {
    const r = createInvite({ label: "op", purpose: "operator", role: "owner", expiresInHours: null })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const p = peekInvite(r.code)!
    expect(Date.parse(p.expiresAt!)).toBeGreaterThan(Date.now() + 6 * 86400_000)
    const wrong = verifyInvite(r.code, { purpose: "portal" })
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.reason).toBe("wrong_purpose")
    expect(revokeInvite(r.id).ok).toBe(true)
    const v = verifyInvite(r.code, { purpose: "operator" })
    expect(v.ok).toBe(false)
  })
  it("CLI-generated invite verifies through the hub library (same crypto)", () => {
    const out = execFileSync("node", ["scripts/aurora/invite.mjs", "create", "--purpose", "portal", "--label", "cli", "--json"], {
      cwd: path.resolve(__dirname, ".."),
      env: { ...process.env, HUB_DATA_DIR: TMP },
      encoding: "utf8",
    })
    const j = JSON.parse(out)
    expect(peekInvite(j.code)?.label).toBe("cli")
    expect(softCheck(j.token).ok).toBe(true)
  })
})

describe("operator enrollment + login", () => {
  it("enrolls with TOTP, logs in, refuses replay, locks after failures", async () => {
    const r = await beginEnrollment({ username: "ops.one", password: "Gr4nite!Harbor-Lantern", role: "owner", inviteId: null })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const stored = fs.readFileSync(__operatorsFile(), "utf8")
    expect(stored).not.toContain(r.secret)
    expect(stored).not.toContain("Gr4nite!Harbor-Lantern")
    expect(confirmEnrollment(r.operator.id, "000000").ok).toBe(totpAt(r.secret, Date.now()) === "000000")
    const c = confirmEnrollment(r.operator.id, totpAt(r.secret, Date.now()))
    expect(c.ok).toBe(true)
    // same step code is now consumed
    expect((await login("ops.one", "Gr4nite!Harbor-Lantern", totpAt(r.secret, Date.now()))).ok).toBe(false)
    const next = totpAt(r.secret, Date.now() + 30_000)
    expect((await login("ops.one", "Gr4nite!Harbor-Lantern", next)).ok).toBe(true)
    for (let i = 0; i < 5; i++) await login("ops.one", "wrong-password", "123456")
    const locked = await login("ops.one", "Gr4nite!Harbor-Lantern", totpAt(r.secret, Date.now() + 60_000))
    expect(locked.ok).toBe(false)
    if (!locked.ok) expect(locked.error).toBe("locked")
  }, 60_000)
  it("unknown users get the generic error", async () => {
    const r = await login("nobody", "x", "123456")
    expect(r).toEqual({ ok: false, error: "invalid_credentials" })
  }, 30_000)
})
