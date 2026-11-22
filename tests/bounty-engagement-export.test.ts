/**
 * osec5 — bounty ↔ engagements DB link (fail-closed scope) + report export from real data.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"

type Store = typeof import("@/lib/bounty/store")
type Eng = typeof import("@/lib/offsec/engagements-store")
type Exp = typeof import("@/lib/bounty/export")
let S: Store
let E: Eng
let X: Exp
let engId = ""
const cwd0 = process.cwd()

beforeAll(async () => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "bounty-osec5-")))
  E = await import("@/lib/offsec/engagements-store")
  S = await import("@/lib/bounty/store")
  X = await import("@/lib/bounty/export")
  const r = E.createEngagement({ name: "Acme VDP", client: "Acme", scope: ["*.acme.test", "app.acme.io", "!admin.acme.test"], authorizedBy: "ROE-42" })
  if (!r.ok) throw new Error(r.error)
  engId = r.engagement.id
  E.addFinding(engId, { title: "Reflected XSS in search", severity: "high", target: "https://shop.acme.test/search", description: "q param reflected" })
  E.addFinding(engId, { title: "Verbose banner", severity: "low", target: "shop.acme.test", description: "server header" })
  E.addFinding(engId, { title: "Unrelated", severity: "critical", target: "other.acme.test", description: "x" })
})
afterAll(() => process.chdir(cwd0))

describe("createBounty + engagement scope", () => {
  it("legacy path (title + summary only) still works and is scope-unverified", () => {
    const r = S.createBounty({ title: "Legacy", summary: "plain disclosure" })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.submission.scopeVerified).toBe(false)
      expect(r.submission.engagementId).toBeUndefined()
    }
  })
  it("in-scope targets on a linked engagement are scope-verified", () => {
    const r = S.createBounty({ title: "XSS", summary: "reflected", severity: "high", engagementId: engId, program: "Acme VDP", platform: "hackerone", targets: ["shop.acme.test"] })
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.submission).toMatchObject({ scopeVerified: true, platform: "hackerone", program: "Acme VDP", targets: ["shop.acme.test"] })
  })
  it("out-of-scope / excluded targets are REFUSED (fail-closed)", () => {
    const r = S.createBounty({ title: "x", summary: "y", engagementId: engId, targets: ["shop.acme.test", "admin.acme.test", "evil.example"] })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).toMatch(/Out of scope/)
      expect(r.outOfScope).toEqual(["admin.acme.test", "evil.example"])
    }
  })
  it("unknown engagement is refused; unknown platform dropped", () => {
    expect(S.createBounty({ title: "x", summary: "y", engagementId: "nope" }).ok).toBe(false)
    const r = S.createBounty({ title: "p", summary: "q", platform: "myspace" })
    expect(r.ok && r.submission.platform).toBeUndefined()
  })
  it("closed engagements accept no new submissions", () => {
    const c = E.createEngagement({ name: "Old", scope: ["old.test"] })
    if (!c.ok) throw new Error(c.error)
    E.setStatus(c.engagement.id, "closed")
    const r = S.createBounty({ title: "x", summary: "y", engagementId: c.engagement.id, targets: ["old.test"] })
    expect(r.ok).toBe(false)
  })
  it("weaponized content filter still applies", () => {
    expect(S.createBounty({ title: "shellcode drop", summary: "x", engagementId: engId }).ok).toBe(false)
  })
})

describe("export", () => {
  it("builds markdown + json from real stored data only", () => {
    const sub = S.listBounties().find((s) => s.title === "XSS")!
    const eng = S.getEngagementForBounty(sub)
    expect(eng?.name).toBe("Acme VDP")
    const x = X.buildBountyExport(sub, eng, new Date("2026-11-22T18:00:00Z"))
    expect(x.targets).toEqual([{ asset: "shop.acme.test", inScope: true }])
    expect(x.relatedFindings.map((f) => f.title)).toEqual(["Reflected XSS in search", "Verbose banner"])
    const md = X.renderBountyMarkdown(x)
    expect(md).toContain("# XSS")
    expect(md).toContain("| Platform | hackerone |")
    expect(md).toContain("Scope verified | yes")
    expect(md).toContain("`shop.acme.test` — in scope")
    expect(md).toContain("Reflected XSS in search")
    expect(md).not.toContain("Unrelated")
    expect(md).toMatch(/Steps to reproduce\n\n_Not recorded in the hub/)
    expect(md).toContain("Christian Wilford (s3v3n)")
  })
  it("unlinked submission says so instead of inventing scope", () => {
    const sub = S.listBounties().find((s) => s.title === "Legacy")!
    const md = X.renderBountyMarkdown(X.buildBountyExport(sub, null))
    expect(md).toContain("| Engagement | not linked |")
    expect(md).toContain("Scope verified | NO")
    expect(md).toContain("_No assets recorded._")
    expect(md).not.toContain("Related engagement findings")
  })
  it("table cells escape pipes / newlines; filename is a safe slug", () => {
    const r = S.createBounty({ title: "A | B\nC", summary: "s", program: "P|Q" })
    if (!r.ok) throw new Error(r.error)
    const md = X.renderBountyMarkdown(X.buildBountyExport(r.submission, null))
    expect(md).toContain("| Program | P\\|Q |")
    expect(X.exportFilename(r.submission, "md")).toMatch(/^bounty-a-b-c-[0-9a-f]{8}\.md$/)
  })
})
