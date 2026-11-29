import { beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cai-perm-"))
process.env.COMPANION_DATA_DIR = tmp
process.env.AUDIT_LOG_DIR = path.join(tmp, "audit")
process.env.ECHONEXUS_DATA_DIR = path.join(tmp, "enx")

const P = await import("@/lib/companion-ai/permissions")
const A = await import("@/lib/companion-ai/actions")

beforeEach(() => {
  P.revokeAll()
  try { fs.unlinkSync(path.join(tmp, "actions.json")) } catch { /* none */ }
})

describe("companion permission layer", () => {
  it("everything is OFF by default", () => {
    const g = P.readGrants()
    for (const k of Object.keys(P.CAPABILITIES)) expect(g[k as keyof typeof g].mode).toBe("off")
  })
  it("auto is refused for destructive capabilities and capped at 4h", () => {
    expect(P.setGrant("code.write", "auto")).toMatchObject({ ok: false, error: "auto_not_allowed_for_destructive" })
    const now = Date.now()
    const r = P.setGrant("web", "auto", { ttlMs: 99 * 3600_000 }, now)
    expect(r.ok).toBe(true)
    if (r.ok) expect(Date.parse(r.grants.web.expiresAt!) - now).toBe(P.MAX_AUTO_MS)
  })
  it("expired auto falls back to ask", () => {
    const now = Date.now()
    P.setGrant("web", "auto", { ttlMs: 60_000 }, now)
    expect(P.readGrants(undefined, now + 61_000).web.mode).toBe("ask")
  })
  it("grants file is written 0600", () => {
    P.setGrant("hub.observe", "ask")
    expect(fs.statSync(path.join(tmp, "grants.json")).mode & 0o777).toBe(0o600)
  })
})

describe("companion action gate", () => {
  it("parses companion-action blocks and strips them from the reply", () => {
    const t = 'Looking.\n```companion-action\n{"tool":"hub.pages","args":{},"why":"map"}\n```\nDone.'
    expect(A.parseProposals(t)).toEqual([{ tool: "hub.pages", args: {}, why: "map" }])
    expect(A.stripProposals(t)).toBe("Looking.\n\nDone.")
    expect(A.parseProposals("```companion-action\n{bad json\n```")[0].tool).toBe("__invalid__")
  })
  it("OFF capability → refused; unknown tool → refused", async () => {
    expect((await A.submitProposal({ tool: "shell", args: { cmd: "id" } }, "test")).status).toBe("refused")
    expect((await A.submitProposal({ tool: "rm.everything", args: {} }, "test")).status).toBe("refused")
  })
  it("ASK → pending until the operator decides; deny is final", async () => {
    P.setGrant("shell", "ask")
    const r = await A.submitProposal({ tool: "shell", args: { cmd: "id" } }, "test")
    expect(r.status).toBe("pending")
    const d = await A.decide(r.id, false)
    expect(d?.status).toBe("denied")
    expect(await A.decide(r.id, true)).toBeNull()
  })
  it("revoking before approval refuses the pending action", async () => {
    P.setGrant("shell", "ask")
    const r = await A.submitProposal({ tool: "shell", args: { cmd: "id" } }, "test")
    P.revokeAll()
    expect((await A.decide(r.id, true))?.status).toBe("refused")
  })
  it("AUTO executes non-destructive tools but always-ask tools still wait", async () => {
    P.setGrant("hub.observe", "auto")
    const r = await A.submitProposal({ tool: "hub.pages", args: {} }, "test")
    expect(["done", "failed"]).toContain(r.status)
    P.setGrant("lab.pod", "auto")
    expect((await A.submitProposal({ tool: "pod.create", args: {} }, "test")).status).toBe("pending")
  })
})
