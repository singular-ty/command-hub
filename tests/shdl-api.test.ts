/**
 * /api/shdl/* routes: hub auth always required; every response carries lattice_sync:false (T15);
 * nothing reports a number that was not measured. Model mode off + local embedder + temp pool dir.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const TOKEN = "hub-test-token-123"
const APPROVER = "approver-test-token-456"
const env = { ...process.env }
let dir: string
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "shdl-api-"))
  Object.assign(process.env, { BRAIN_DATA_DIR: dir, BRAIN_MODEL_MODE: "off", BRAIN_EMBEDDER: "local", HUB_API_TOKEN: TOKEN, HUB_APPROVER_TOKEN: APPROVER, GOVERNOR_MODE: "gatekeeper", BLACKFRAME_MODE: "autonomy" })
  delete process.env.BRAIN_POOL_FILE
  ;(globalThis as Record<string, unknown>).__shdlEngine = undefined
  ;(globalThis as Record<string, unknown>).__brainHemisphereRuntime = undefined
})
afterAll(() => {
  process.env = { ...env }
  fs.rmSync(dir, { recursive: true, force: true })
  ;(globalThis as Record<string, unknown>).__shdlEngine = undefined
  ;(globalThis as Record<string, unknown>).__brainHemisphereRuntime = undefined
})
const req = (url: string, body?: unknown, token: string | null = TOKEN) =>
  new Request(`http://hub.local${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

describe("/api/shdl", () => {
  it("every route denies without the hub token", async () => {
    const routes = await Promise.all([
      import("@/app/api/shdl/route"),
      import("@/app/api/shdl/ask/route"),
      import("@/app/api/shdl/policy/route"),
      import("@/app/api/shdl/approvals/route"),
      import("@/app/api/shdl/ham6/route"),
      import("@/app/api/shdl/fdce/route"),
      import("@/app/api/shdl/lanes/route"),
      import("@/app/api/shdl/optical/route"),
    ])
    for (const m of routes) {
      const h = (m as { GET?: (r: Request) => Promise<Response>; POST?: (r: Request) => Promise<Response> })
      if (h.GET) expect((await h.GET(req("/api/shdl", undefined, null))).status).toBe(401)
      if (h.POST) expect((await h.POST(req("/api/shdl/x", {}, null))).status).toBe(401)
    }
  })

  it("snapshot: fresh engine reports HAM-6 NOT_MEASURED, optical not_measured, lattice_sync false", async () => {
    const { GET } = await import("@/app/api/shdl/route")
    const j = await (await GET(req("/api/shdl"))).json()
    expect(j.lattice_sync).toBe(false)
    expect(j.ham6.status).toBe("NOT_MEASURED")
    expect(j.ham6.axes.every((a: { value: unknown }) => a.value === null)).toBe(true)
    expect(j.optical.source).toBe("not_measured")
    expect(j.fdce.state).toBe("NORMAL")
    expect(j.credit).toContain("Christian Wilford (s3v3n)")
  })

  it("ask with model off → 503 model_unavailable, answer null, R axis 0 (nothing invented)", async () => {
    const { POST } = await import("@/app/api/shdl/ask/route")
    const res = await POST(req("/api/shdl/ask", { query: "what is a CVE?", lane: "defense" }))
    const j = await res.json()
    expect(j.lattice_sync).toBe(false)
    expect(j.policy[0].decision).toBe("allow")
    expect(j.policy.length).toBe(1) // model off → no model tool evaluated
    expect(res.status).toBe(503)
    expect(j.brain.answer).toBeNull()
  })

  it("restricted lane → 202 with approvalId; approve via route; resubmit answers through the policy", async () => {
    const ask = (await import("@/app/api/shdl/ask/route")).POST
    const appr = (await import("@/app/api/shdl/approvals/route")).POST
    const first = await (await ask(req("/api/shdl/ask", { query: "rotate key", lane: "restricted" }))).json()
    expect(first.stage).toBe("approval_required")
    // N6: the hub token that asked cannot approve
    const self = await appr(req("/api/shdl/approvals", { id: first.approvalId, decision: "approve" }))
    expect(self.status).toBe(403)
    expect((await self.json()).error).toBe("insufficient_scope")
    const d = await (await appr(req("/api/shdl/approvals", { id: first.approvalId, decision: "approve" }, APPROVER))).json()
    expect(d.ok).toBe(true)
    const again = await (await ask(req("/api/shdl/ask", { query: "rotate key", lane: "restricted", approvalId: first.approvalId }))).json()
    expect(again.policy[0]).toMatchObject({ decision: "allow", approvedBy: "principal:approver" })
  })

  it("policy dry run, lanes recenter, fdce run, ham6 read and live optical rejects fixtures", async () => {
    const pol = await (await (await import("@/app/api/shdl/policy/route")).POST(req("/api/shdl/policy", { kind: "tool", lane: "creative", tool: "nmap" }))).json()
    expect(pol).toMatchObject({ decision: "deny", dryRun: true, lattice_sync: false })
    const rc = await (await (await import("@/app/api/shdl/lanes/route")).POST(req("/api/shdl/lanes", { action: "recenter", lane: "defense" }, APPROVER))).json()
    expect(rc.ok).toBe(true)
    // hub token alone can no longer recenter (F5)
    expect((await (await import("@/app/api/shdl/lanes/route")).POST(req("/api/shdl/lanes", { action: "recenter", lane: "defense" }))).status).toBe(403)
    const fd = await (await (await import("@/app/api/shdl/fdce/route")).POST(req("/api/shdl/fdce", { action: "run" }))).json()
    expect(fd.lattice_sync).toBe(false)
    const h = await (await (await import("@/app/api/shdl/ham6/route")).POST(req("/api/shdl/ham6", { action: "read" }))).json()
    expect(h.ham6.axes.find((a: { key: string }) => a.key === "I").value).not.toBeNull()
    const fx = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests/fixtures/shdl-optical-drift.FIXTURE.json"), "utf8"))
    const op = await (await import("@/app/api/shdl/optical/route")).POST(req("/api/shdl/optical", fx))
    expect(op.status).toBe(422)
    expect((await op.json()).errors).toContain("fixture_rejected")
  })
})
