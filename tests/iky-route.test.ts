/**
 * /api/offsec/iky — hub-token gate, not-running state, staged legal ladder.
 * iKy is pointed at a closed loopback port so no real backend is contacted.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

const TOKEN = "iky-route-test-token-0123456789"
const env = { ...process.env }
const cwd = process.cwd()
let route: typeof import("@/app/api/offsec/iky/route")
let ladder: typeof import("@/lib/offsec/scope-ladder")

beforeAll(async () => {
  process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "iky-route-")))
  route = await import("@/app/api/offsec/iky/route")
  ladder = await import("@/lib/offsec/scope-ladder")
})
afterAll(() => {
  process.chdir(cwd)
  process.env = { ...env }
})
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "HUB_OPEN_LAB", "IKY_OSINT_ENABLED"]) delete process.env[k]
  process.env.IKY_API_URL = "http://127.0.0.1:1"
})

const get = (q: string, token?: string) =>
  new NextRequest(`http://hub.local/api/offsec/iky${q}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
const post = (body: unknown, token?: string) =>
  new NextRequest("http://hub.local/api/offsec/iky", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })

describe("iKy proxy auth", () => {
  it("fails closed with no token configured, even in open-lab mode", async () => {
    expect((await route.GET(get("?op=status"))).status).toBe(403)
    process.env.HUB_OPEN_LAB = "1"
    expect((await route.GET(get("?op=status"))).status).toBe(403)
    expect((await route.POST(post({ module: "github", selector: "x" }))).status).toBe(403)
  })
  it("401 on missing or wrong token for every op", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    for (const q of ["?op=status", `?op=state&task=9a098dae-12bc-43c5-9372-0050b9f19615&module=github`, "?op=result&task=9a098dae-12bc-43c5-9372-0050b9f19615"]) {
      expect((await route.GET(get(q))).status).toBe(401)
      expect((await route.GET(get(q, "wrong"))).status).toBe(401)
    }
    expect((await route.POST(post({ module: "github", selector: "x" }))).status).toBe(401)
  })
})

describe("iKy not running", () => {
  it("status reports running:false with start steps, and no results", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const res = await route.GET(get("?op=status", TOKEN))
    expect(res.status).toBe(200)
    const d = await res.json()
    expect(d.iky.running).toBe(false)
    expect(d.iky.startSteps.join(" ")).toMatch(/kennbroorg\/iKy/)
    expect(d.stage1Enabled).toBe(false)
    expect(d.upstream.license).toBe("GPL-3.0")
  })
  it("result op on a down backend is an error, never data", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const res = await route.GET(get("?op=result&task=9a098dae-12bc-43c5-9372-0050b9f19615", TOKEN))
    expect(res.status).toBe(503)
    expect((await res.json()).view).toBeUndefined()
  })
})

describe("iKy staged legal ladder", () => {
  it("stage 1 blocks when IKY_OSINT_ENABLED is off", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const res = await route.POST(post({ module: "github", selector: "s3v3nlabs" }, TOKEN))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: "ladder_blocked", stage: 1 })
  })
  it("stage 2 blocks a selector outside the scope; stage 3 needs the attestation; allowed run reaches iKy (down → 503)", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.IKY_OSINT_ENABLED = "1"
    const c = ladder.createScope({
      name: "self osint",
      authorizationRef: "self-owned accounts",
      authorizedTargets: ["s3v3nlabs"],
      operatorIdentity: "tester",
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    })
    expect(c.ok).toBe(true)
    if (!c.ok) return
    ladder.setScopeActive(c.scope.id, true)
    const out = await route.POST(post({ module: "github", selector: "someone-else", scopeId: c.scope.id, attestation: `authorized under scope ${c.scope.id}` }, TOKEN))
    expect(await out.json()).toMatchObject({ stage: 2 })
    const noAtt = await route.POST(post({ module: "github", selector: "s3v3nlabs", scopeId: c.scope.id }, TOKEN))
    expect(await noAtt.json()).toMatchObject({ stage: 3 })
    const ok = await route.POST(post({ module: "github", selector: "s3v3nlabs", scopeId: c.scope.id, attestation: `authorized under scope ${c.scope.id}` }, TOKEN))
    expect(ok.status).toBe(503)
    const audit = ladder.readAudit(10)
    expect(audit.filter((a) => a.capability === "osint:iky:github").length).toBeGreaterThanOrEqual(3)
  })
})
