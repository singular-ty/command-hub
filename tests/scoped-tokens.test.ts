/**
 * N6 token split (security batch 2026-11-27): the hub token cannot mint or approve, the minter
 * cannot approve, the approver cannot mint, values must differ, and nobody approves their own
 * request. Commander tokens carry the minter id and their nonces survive a process restart.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

const HUB = "hub-token-aaaaaaaaaaaaaaaa"
const MINT = "mint-token-bbbbbbbbbbbbbbbb"
const APPROVE = "approve-token-cccccccccccccc"
const ENV = { ...process.env }
let nonceDir = ""
beforeEach(() => {
  nonceDir = fs.mkdtempSync(path.join(os.tmpdir(), "nonce-"))
  Object.assign(process.env, {
    HUB_API_TOKEN: HUB, HUB_MINT_TOKEN: MINT, HUB_APPROVER_TOKEN: APPROVE,
    COMMANDER_TOKEN_SECRET: "s".repeat(40), COMMANDER_NONCE_STORE: path.join(nonceDir, "used.jsonl"),
  })
  vi.resetModules()
})
afterEach(() => {
  process.env = { ...ENV }
  fs.rmSync(nonceDir, { recursive: true, force: true })
})
const post = (url: string, body: unknown, tok?: string) =>
  new Request(`http://127.0.0.1${url}`, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body) })

describe("scope separation", () => {
  it("only the minter mints Commander tokens", async () => {
    const { POST } = await import("@/app/api/commander/token/route")
    const body = { action: "glyphsnap train", target: "glyphsnap-job:1" }
    expect((await POST(post("/api/commander/token", body, HUB))).status).toBe(403)
    expect((await POST(post("/api/commander/token", body, APPROVE))).status).toBe(403)
    expect((await POST(post("/api/commander/token", body))).status).toBe(401)
    const ok = await POST(post("/api/commander/token", body, MINT))
    expect(ok.status).toBe(200)
    const tok = (await ok.json()).token as string
    const claims = JSON.parse(Buffer.from(tok.split(".")[0], "base64url").toString())
    expect(claims).toMatchObject({ v: 2, mby: "principal:minter" })
  })
  it("the minter cannot approve SHDL requests", async () => {
    const { POST } = await import("@/app/api/shdl/approvals/route")
    const r = await POST(post("/api/shdl/approvals", { id: "apr_x", decision: "approve" }, MINT))
    expect(r.status).toBe(403)
    expect((await r.json()).error).toBe("insufficient_scope")
  })
  it("fails closed when two scoped tokens share a value, or the approver is unset", async () => {
    process.env.HUB_APPROVER_TOKEN = MINT
    const { requireScopedToken } = await import("@/lib/security/scoped-tokens")
    const r = requireScopedToken(post("/x", {}, MINT), "mint", "t")
    expect(r.denied?.status).toBe(503)
    delete process.env.HUB_APPROVER_TOKEN
    const r2 = requireScopedToken(post("/x", {}, MINT), "approve", "t")
    expect(r2.denied?.status).toBe(503)
  })
  it("containment overrides (sigma-lane retune) need the approver", async () => {
    const { POST } = await import("@/app/api/sigma-lane/route")
    expect((await POST(post("/api/sigma-lane", { action: "retune", laneId: "focus" }, HUB))).status).toBe(403)
    expect((await POST(post("/api/sigma-lane", { action: "retune", laneId: "focus" }, APPROVE))).status).toBe(200)
  })
})

describe("self-approval", () => {
  it("ApprovalQueue refuses an approve decided by the requesting principal", async () => {
    const { ApprovalQueue } = await import("@/lib/shdl/constraint/sigma-c2")
    const events: string[] = []
    const q = new ApprovalQueue({ emit: (_s: string, t: string) => events.push(t) } as never)
    const r = q.request({ kind: "admin", lane: "restricted", actor: "principal:approver" } as never, "h1", ["x"])
    expect(q.decide(r.id, true, "principal:approver")?.status).toBe("pending")
    expect(events).toContain("ApprovalSelfRefused")
    expect(q.decide(r.id, false, "principal:approver")?.status).toBe("rejected")
  })
  it("Commander token refuses a requester equal to the minter", async () => {
    const { mintCommanderToken, verifyCommanderToken } = await import("@/lib/security/commander-token")
    const t = mintCommanderToken({ action: "a", target: "b", mintedBy: "principal:minter" })
    expect(verifyCommanderToken(t, { action: "a", target: "b", requester: "principal:minter" })).toEqual({ ok: false, error: "self_approval" })
    expect(verifyCommanderToken(t, { action: "a", target: "b", requester: "principal:hub" }).ok).toBe(true)
  })
})

describe("Commander nonce persistence (Heimdall P3b)", () => {
  it("a token used in one process is refused after a module reload (simulated restart)", async () => {
    const m1 = await import("@/lib/security/commander-token")
    const t = m1.mintCommanderToken({ action: "a", target: "b" })
    expect(m1.verifyCommanderToken(t, { action: "a", target: "b" }).ok).toBe(true)
    vi.resetModules()
    const m2 = await import("@/lib/security/commander-token")
    expect(m2.verifyCommanderToken(t, { action: "a", target: "b" })).toEqual({ ok: false, error: "nonce_reused" })
  })
  it("a v1-format token (no minter id) is refused", async () => {
    const crypto = await import("crypto")
    const { verifyCommanderToken } = await import("@/lib/security/commander-token")
    const payload = Buffer.from(JSON.stringify({ v: 1, act: "a", tgt: "b", ref: null, exp: Date.now() + 60000, nonce: "n" })).toString("base64url")
    const sig = crypto.createHmac("sha256", "s".repeat(40)).update(payload).digest("base64url")
    expect(verifyCommanderToken(`${payload}.${sig}`, { action: "a", target: "b" })).toEqual({ ok: false, error: "unexpected_fields" })
  })
})
