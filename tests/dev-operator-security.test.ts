/**
 * N2 / F9 residual — /api/dev-operator auth, module id jail, signed-only stubs under SECURE_MODE.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import fs from "fs"
import os from "os"
import path from "path"
import { resolveContained, validateModuleId } from "@/lib/security/module-id"

const TOKEN = "t".repeat(40)
const ENV = { ...process.env }
const CWD = process.cwd()
let tmp = ""

function req(body: unknown, token?: string) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (token) headers.authorization = `Bearer ${token}`
  return new Request("http://127.0.0.1/api/dev-operator", { method: "POST", headers, body: JSON.stringify(body) })
}
const manifest = (id: string) => ({ id, name: "probe", version: "0.0.1", description: "", permissions: [] })

const verifiedLoader = (ids: string[]) => async () => ({
  ok: true,
  source: "bundled" as const,
  index: { version: "1", generatedAt: "", modules: ids.map((id) => ({ id, valid: true })) } as never,
  signature: { status: "verified", verified: true, keySource: "bundled" } as never,
})

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "devop-sec-"))
  fs.mkdirSync(path.join(tmp, "work", "modules"), { recursive: true })
  process.chdir(path.join(tmp, "work"))
  // keep learn/correction writes out of the real symbolic-memory vault
  process.env.S3V3N_SIGMA_MEMORY = path.join(tmp, "sigma-memory")
  process.env.S3V3N_DEV_OPERATOR_LEARN_DIR = path.join(tmp, "learn")
  process.env.S3V3N_DEV_OPERATOR_MEMORY = path.join(tmp, "dev-operator-memory.jsonl")
  process.env.S3V3N_PRIVACY_KEY = "f".repeat(64)
  vi.resetModules()
})
afterEach(() => {
  process.chdir(CWD)
  process.env = { ...ENV }
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe("module id validation", () => {
  it("accepts plain slugs only", () => {
    expect(validateModuleId("my-module").ok).toBe(true)
    for (const bad of ["../escaped-dir", "..", "a/b", "a\\b", "/etc", "Foo", "a", "-x", "x-", "a--b", " x", "proposals", "x".repeat(49), "%2e%2e", "a.b"]) {
      expect(validateModuleId(bad).ok, bad).toBe(false)
    }
  })
  it("resolveContained refuses escapes and nested paths", () => {
    expect(resolveContained("/r/modules", "ok")).toBe(path.resolve("/r/modules/ok"))
    expect(resolveContained("/r/modules", "../x")).toBeNull()
    expect(resolveContained("/r/modules", "/etc")).toBeNull()
    expect(resolveContained("/r/modules", "a/b")).toBeNull()
    expect(resolveContained("/r/modules", ".")).toBeNull()
  })
})

describe("/api/dev-operator", () => {
  it("rejects unauthenticated POST under SECURE_MODE with no token configured (probe N2 replay)", async () => {
    delete process.env.HUB_API_TOKEN
    process.env.SECURE_MODE = "1"
    const { POST } = await import("@/app/api/dev-operator/route")
    const res = await POST(req({ action: "create_module_stub", manifest: manifest("../escaped-dir") }))
    expect(res.status).toBe(403)
    expect(fs.existsSync(path.join(tmp, "escaped-dir"))).toBe(false)
  })
  it("rejects a wrong token with 401 and GET without token", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const { POST, GET } = await import("@/app/api/dev-operator/route")
    expect((await POST(req({ action: "learn", note: "x" }, "nope"))).status).toBe(401)
    expect((await GET(new Request("http://127.0.0.1/api/dev-operator"))).status).toBe(401)
  })
  it("open lab does not open dev-operator POST (privileged)", async () => {
    delete process.env.HUB_API_TOKEN
    delete process.env.SECURE_MODE
    process.env.HUB_OPEN_LAB = "1"
    const { POST } = await import("@/app/api/dev-operator/route")
    expect((await POST(req({ action: "save_pref", prefs: {} }))).status).toBe(403)
  })
  it("authenticated traversal id is refused and nothing is written outside modules/", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    delete process.env.SECURE_MODE
    const { POST } = await import("@/app/api/dev-operator/route")
    for (const id of ["../escaped-dir", "../../etc", "modules/../../x", "UPPER"]) {
      const res = await POST(req({ action: "create_module_stub", manifest: manifest(id) }, TOKEN))
      expect(res.status, id).toBe(400)
    }
    expect(fs.existsSync(path.join(tmp, "escaped-dir"))).toBe(false)
    expect(fs.readdirSync(path.join(tmp, "work", "modules"))).toEqual([])
  })
  it("authenticated valid id outside SECURE_MODE writes a DISABLED stub, not registered as enabled", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    delete process.env.SECURE_MODE
    const { POST } = await import("@/app/api/dev-operator/route")
    const res = await POST(req({ action: "create_module_stub", manifest: { ...manifest("safe-stub"), enabled: true } }, TOKEN))
    const j = (await res.json()) as { ok: boolean; enabled: boolean; signed: boolean }
    expect(res.status).toBe(200)
    expect(j).toMatchObject({ ok: true, enabled: false, signed: false })
    const written = JSON.parse(fs.readFileSync(path.join(tmp, "work", "modules", "safe-stub", "module.json"), "utf8"))
    expect(written.enabled).toBe(false)
    expect(fs.existsSync(path.join(tmp, "work", "data", "modules-registry"))).toBe(false)
  })
  it("SECURE_MODE refuses an unsigned module (403) even with a valid token", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.SECURE_MODE = "1"
    const { POST } = await import("@/app/api/dev-operator/route")
    const res = await POST(req({ action: "create_module_stub", manifest: manifest("unsigned-mod") }, TOKEN))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe("secure_mode_requires_signed_module")
  })
  it("SECURE_MODE allows a module present in the VERIFIED index and installs via the gate", async () => {
    process.env.SECURE_MODE = "1"
    const { createModuleStub } = await import("@/lib/dev-operator/actions")
    const r = await createModuleStub(manifest("signed-mod") as never, { loader: verifiedLoader(["signed-mod"]) })
    expect(r).toMatchObject({ ok: true, signed: true, enabled: true })
    const state = JSON.parse(fs.readFileSync(path.join(tmp, "work", "data", "marketplace", "state.json"), "utf8"))
    expect(state["signed-mod"]).toMatchObject({ installed: true })
  })
  it("refuses a pre-planted symlink at modules/<id>", async () => {
    delete process.env.SECURE_MODE
    fs.mkdirSync(path.join(tmp, "outside"))
    fs.symlinkSync(path.join(tmp, "outside"), path.join(tmp, "work", "modules", "linked"))
    const { createModuleStub } = await import("@/lib/dev-operator/actions")
    const r = await createModuleStub(manifest("linked") as never, { loader: verifiedLoader([]) })
    expect(r).toMatchObject({ ok: false, error: "module_path_not_plain_dir" })
    expect(fs.readdirSync(path.join(tmp, "outside"))).toEqual([])
  })
  it("F12: learn notes are stored as source 'api', never 'operator'", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const { POST } = await import("@/app/api/dev-operator/route")
    const src = fs.readFileSync(path.join(CWD, "app/api/dev-operator/route.ts"), "utf8")
    expect(src).not.toMatch(/source:\s*"operator"/)
    const res = await POST(req({ action: "learn", note: "prefer short answers" }, TOKEN))
    expect(res.status).toBe(200)
  })
})

describe("/api/modules", () => {
  it("POST requires hub auth and lands disabled", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.S3V3N_DEV_CONSOLE = "1"
    const { POST } = await import("@/app/api/modules/route")
    const mk = (t?: string) => new Request("http://127.0.0.1/api/modules", { method: "POST", headers: t ? { authorization: `Bearer ${t}` } : {}, body: JSON.stringify(manifest("reg-mod")) })
    expect((await POST(mk())).status).toBe(401)
    const res = await POST(mk(TOKEN))
    expect(res.status).toBe(200)
    expect((await res.json()).manifest.enabled).toBe(false)
    const bad = new Request("http://127.0.0.1/api/modules", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(manifest("../x")) })
    expect((await POST(bad)).status).toBe(400)
  })
})
