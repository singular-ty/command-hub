/**
 * Phone Suite /api/adb/{install,push,pull,files,forward,logcat} — auth gating (fail closed),
 * input validation (no metacharacters / traversal reach adb), honest no-device / no-adb
 * degradation, and audit logging. adbTools is mocked so no real adb/device is touched.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const adb = vi.hoisted(() => ({
  installAPK: vi.fn(),
  pushFile: vi.fn(),
  pullFile: vi.fn(),
  listDirectory: vi.fn(),
  forwardPort: vi.fn(),
  removeForward: vi.fn(),
  listForwards: vi.fn(),
  readLogcat: vi.fn(),
  clearLogcat: vi.fn(),
}))
vi.mock("@/lib/graphene/adbTools", () => ({ adbTools: adb }))

const TOKEN = "adb-phone-route-test-token-0123456789"
const env = { ...process.env }
const cwd = process.cwd()
let tmp = ""
let install: typeof import("@/app/api/adb/install/route")
let push: typeof import("@/app/api/adb/push/route")
let pull: typeof import("@/app/api/adb/pull/route")
let files: typeof import("@/app/api/adb/files/route")
let forward: typeof import("@/app/api/adb/forward/route")
let logcat: typeof import("@/app/api/adb/logcat/route")
let ladder: typeof import("@/lib/offsec/scope-ladder")

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "adb-routes-"))
  process.chdir(tmp)
  install = await import("@/app/api/adb/install/route")
  push = await import("@/app/api/adb/push/route")
  pull = await import("@/app/api/adb/pull/route")
  files = await import("@/app/api/adb/files/route")
  forward = await import("@/app/api/adb/forward/route")
  logcat = await import("@/app/api/adb/logcat/route")
  ladder = await import("@/lib/offsec/scope-ladder")
})
afterAll(() => {
  process.chdir(cwd)
  process.env = { ...env }
})
beforeEach(() => {
  for (const k of ["HUB_API_TOKEN", "OPERATOR_API_TOKEN", "HEIMDALL_API_KEY", "SECURE_MODE", "HUB_OPEN_LAB"]) delete process.env[k]
  process.env.HUB_API_TOKEN = TOKEN
  process.env.PHONE_SUITE_WORKSPACE = path.join(tmp, "ws")
  for (const f of Object.values(adb)) f.mockReset()
})

const auth = { authorization: `Bearer ${TOKEN}` }
const json = (url: string, method: string, body: unknown, headers: Record<string, string> = auth) =>
  new NextRequest(`http://hub.local${url}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })
const get = (url: string, headers: Record<string, string> = auth) => new NextRequest(`http://hub.local${url}`, { headers })
const multipart = (url: string, form: FormData, headers: Record<string, string> = auth) =>
  new NextRequest(`http://hub.local${url}`, { method: "POST", headers, body: form })
const APK_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4])

describe("auth gate (fail closed)", () => {
  it("403 for every route when no hub token is configured, even in open-lab mode", async () => {
    delete process.env.HUB_API_TOKEN
    process.env.HUB_OPEN_LAB = "1"
    const res = await Promise.all([
      install.POST(json("/api/adb/install", "POST", { deviceId: "emulator-5554", file: "a.apk" }, {})),
      pull.POST(json("/api/adb/pull", "POST", { deviceId: "emulator-5554", remotePath: "/sdcard/a" }, {})),
      files.GET(get("/api/adb/files?deviceId=emulator-5554", {})),
      forward.GET(get("/api/adb/forward?deviceId=emulator-5554", {})),
      logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554", {})),
    ])
    expect(res.map((r) => r.status)).toEqual([403, 403, 403, 403, 403])
    expect(Object.values(adb).every((f) => f.mock.calls.length === 0)).toBe(true)
  })

  it("401 for a wrong token", async () => {
    const bad = { authorization: "Bearer nope" }
    expect((await logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554", bad))).status).toBe(401)
    expect((await forward.POST(json("/api/adb/forward", "POST", { deviceId: "emulator-5554", local: "tcp:8080", remote: "tcp:8080" }, bad))).status).toBe(401)
    const form = new FormData()
    form.set("deviceId", "emulator-5554")
    form.set("file", new File([new Uint8Array([1])], "x.txt"))
    expect((await push.POST(multipart("/api/adb/push", form, bad))).status).toBe(401)
    expect(adb.forwardPort).not.toHaveBeenCalled()
    expect(adb.pushFile).not.toHaveBeenCalled()
  })
})

describe("input validation never reaches adb", () => {
  it("rejects shell metacharacters in serials and device paths", async () => {
    for (const id of ["emulator-5554;id", "$(reboot)", "a b", "../x"]) {
      const r = await files.GET(get(`/api/adb/files?deviceId=${encodeURIComponent(id)}&path=/sdcard`))
      expect(r.status).toBe(400)
    }
    for (const p of ["/sdcard/../data", "relative/x", "/sdcard/$(id)", "/sdcard/a;rm", "/sdcard/'q'"]) {
      const r = await pull.POST(json("/api/adb/pull", "POST", { deviceId: "emulator-5554", remotePath: p }))
      expect(r.status).toBe(400)
    }
    expect(adb.listDirectory).not.toHaveBeenCalled()
    expect(adb.pullFile).not.toHaveBeenCalled()
  })

  it("forward: rejects bad specs and privileged local ports", async () => {
    for (const body of [
      { deviceId: "emulator-5554", local: "tcp:80", remote: "tcp:80" },
      { deviceId: "emulator-5554", local: "tcp:8080;id", remote: "tcp:80" },
      { deviceId: "emulator-5554", local: "udp:9000", remote: "tcp:80" },
    ]) {
      expect((await forward.POST(json("/api/adb/forward", "POST", body))).status).toBe(400)
    }
    expect(adb.forwardPort).not.toHaveBeenCalled()
  })

  it("logcat: rejects bad priority/tag and clamps line count", async () => {
    expect((await logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554&priority=Z"))).status).toBe(400)
    expect((await logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554&tag=a;b"))).status).toBe(400)
    adb.readLogcat.mockResolvedValue("11-24 01:02:03.456 W/Tag( 1): hi\n")
    const r = await logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554&lines=999999&tag=ActivityManager&priority=w"))
    expect(r.status).toBe(200)
    expect(adb.readLogcat).toHaveBeenCalledWith("emulator-5554", 2000, ["ActivityManager:W", "*:S"])
  })

  it("install: refuses non-APK uploads and missing workspace files", async () => {
    const form = new FormData()
    form.set("deviceId", "emulator-5554")
    form.set("apk", new File([new Uint8Array([1, 2, 3, 4, 5])], "evil.apk"))
    expect((await install.POST(multipart("/api/adb/install", form))).status).toBe(400)
    const form2 = new FormData()
    form2.set("deviceId", "emulator-5554")
    form2.set("apk", new File([APK_BYTES], "notes.txt"))
    expect((await install.POST(multipart("/api/adb/install", form2))).status).toBe(400)
    expect((await install.POST(json("/api/adb/install", "POST", { deviceId: "emulator-5554", file: "missing.apk" }))).status).toBe(400)
    expect(adb.installAPK).not.toHaveBeenCalled()
  })
})

describe("real calls + honest degradation", () => {
  it("install: stages a real APK upload and calls adbTools.installAPK, audited", async () => {
    adb.installAPK.mockResolvedValue(true)
    const form = new FormData()
    form.set("deviceId", "emulator-5554")
    form.set("apk", new File([APK_BYTES], "my app.apk"))
    const r = await install.POST(multipart("/api/adb/install", form))
    expect(r.status).toBe(200)
    expect(((await r.json()) as { installed: string }).installed).toBe("my_app.apk")
    const [serial, apkPath] = adb.installAPK.mock.calls[0]
    expect(serial).toBe("emulator-5554")
    expect(apkPath).toBe(path.join(tmp, "ws", "apks", "my_app.apk"))
    expect(ladder.readAudit(5).some((a) => a.capability === "phone-suite:adb:install:install" && a.allowed)).toBe(true)
  })

  it("push: stages the upload, pushes to remoteDir/name, removes the staged copy", async () => {
    adb.pushFile.mockResolvedValue(true)
    const form = new FormData()
    form.set("deviceId", "emulator-5554")
    form.set("remoteDir", "/sdcard/Download/")
    form.set("file", new File([new Uint8Array([7, 7, 7])], "../../etc/passwd"))
    const r = await push.POST(multipart("/api/adb/push", form))
    expect(r.status).toBe(200)
    const [, staged, remote] = adb.pushFile.mock.calls[0]
    expect(remote).toBe("/sdcard/Download/passwd")
    expect(String(staged).startsWith(path.join(tmp, "ws", "push"))).toBe(true)
    expect(fs.existsSync(String(staged))).toBe(false)
  })

  it("pull: streams the pulled bytes back as an attachment", async () => {
    adb.pullFile.mockImplementation(async (_id: string, _remote: string, local: string) => {
      fs.writeFileSync(local, "hello device")
      return true
    })
    const r = await pull.POST(json("/api/adb/pull", "POST", { deviceId: "emulator-5554", remotePath: "/sdcard/Download/note.txt" }))
    expect(r.status).toBe(200)
    expect(r.headers.get("content-disposition")).toContain('filename="note.txt"')
    expect(await r.text()).toBe("hello device")
  })

  it("files: parses real ls -la output", async () => {
    adb.listDirectory.mockResolvedValue(
      "total 8\ndrwxrwx--x 2 root sdcard_rw 3452 2026-11-20 10:01 .\ndrwxrwx--x 5 root sdcard_rw 3452 2026-11-20 10:01 Download\n-rw-rw---- 1 root sdcard_rw 1024 2026-11-21 09:00 a.txt\n",
    )
    const r = await files.GET(get("/api/adb/files?deviceId=emulator-5554&path=/sdcard"))
    const d = (await r.json()) as { entries: Array<{ name: string; type: string }> }
    expect(d.entries.map((e) => `${e.type}:${e.name}`)).toEqual(["dir:Download", "file:a.txt"])
  })

  it("no device → 404 device_unavailable; no adb binary → 503 adb_not_installed (never fake success)", async () => {
    adb.listDirectory.mockRejectedValue(new Error("Device emulator-5554 not found"))
    const r1 = await files.GET(get("/api/adb/files?deviceId=emulator-5554"))
    expect(r1.status).toBe(404)
    expect(((await r1.json()) as { error: string }).error).toBe("device_unavailable")
    adb.readLogcat.mockRejectedValue(new Error("Failed to execute ADB: spawn adb ENOENT"))
    const r2 = await logcat.GET(get("/api/adb/logcat?deviceId=emulator-5554"))
    expect(r2.status).toBe(503)
    expect(((await r2.json()) as { error: string }).error).toBe("adb_not_installed")
  })

  it("forward add/list/remove and logcat clear go through adbTools", async () => {
    adb.forwardPort.mockResolvedValue("8080")
    adb.listForwards.mockResolvedValue([{ serial: "emulator-5554", local: "tcp:8080", remote: "tcp:8080" }])
    const add = await forward.POST(json("/api/adb/forward", "POST", { deviceId: "emulator-5554", local: "tcp:8080", remote: "tcp:8080" }))
    expect(add.status).toBe(200)
    expect(adb.forwardPort).toHaveBeenCalledWith("emulator-5554", "tcp:8080", "tcp:8080")
    adb.removeForward.mockResolvedValue("")
    expect((await forward.DELETE(json("/api/adb/forward", "DELETE", { deviceId: "emulator-5554", local: "tcp:8080" }))).status).toBe(200)
    adb.clearLogcat.mockResolvedValue(undefined)
    expect((await logcat.DELETE(json("/api/adb/logcat", "DELETE", { deviceId: "emulator-5554" }))).status).toBe(200)
    expect(adb.clearLogcat).toHaveBeenCalledWith("emulator-5554")
  })
})
