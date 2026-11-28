import { describe, it, expect } from "vitest"
import { useTestHubToken } from "./helpers/hub-auth"
import {
  parsePhoneCommand,
  formatDeviceList,
  formatBattery,
  parsePackages,
  callApi,
  apiError,
  type Fetcher,
} from "@/lib/phonesuite/real-adb-client"
import { GET as devicesGET } from "@/app/api/adb/devices/route"

describe("real phone suite — adb client", () => {
  it("routes terminal input to real adb actions", () => {
    expect(parsePhoneCommand("adb devices")).toEqual({ kind: "devices" })
    expect(parsePhoneCommand("shell dumpsys battery")).toEqual({ kind: "shell", command: "dumpsys battery" })
    expect(parsePhoneCommand("battery")).toEqual({ kind: "battery" })
    // words like "test" are no longer swallowed by a canned 'suppression' message
    expect(parsePhoneCommand("shell ls /data/local/test")).toEqual({ kind: "shell", command: "ls /data/local/test" })
    expect(parsePhoneCommand("frobnicate").kind).toBe("unknown")
  })

  it("battery formatting shows parsed values and never invents fields", () => {
    const out = formatBattery("abc", { battery: { level: 81, status: "Charging", temperature: 29.5 } })
    expect(out).toMatch(/level: 81/)
    expect(out).toMatch(/29.5 °C/)
    expect(out).not.toMatch(/voltage|Ion Cannon/i)
    expect(formatBattery("abc", {})).toMatch(/level: unknown/)
  })

  it("empty / unavailable adb is an explicit state", () => {
    expect(formatDeviceList({ devices: [], adbAvailable: true })).toMatch(/none — connect a phone/)
    expect(formatDeviceList({ devices: [], adbAvailable: false, hint: "install adb" })).toMatch(/adb unavailable/)
  })

  it("surfaces route refusals verbatim", async () => {
    const f: Fetcher = async () => ({ status: 403, json: async () => ({ error: "adb_shell_disabled", detail: "Set ADB_SHELL_ENABLED=1" }) })
    const r = await callApi(f, "/api/adb/x/shell", { method: "POST" })
    expect(r.ok).toBe(false)
    expect(apiError(r)).toBe("adb_shell_disabled — Set ADB_SHELL_ENABLED=1")
  })

  it("parses pm list packages", () => {
    expect(parsePackages("package:com.b\npackage:com.a\n")).toEqual(["com.a", "com.b"])
  })

  it("real /api/adb/devices on this host returns a real (possibly empty) list", async () => {
    const res = await devicesGET(new Request("http://hub.local/api/adb/devices", { headers: useTestHubToken() }))
    const body = (await res.json()) as Record<string, unknown>
    expect(Array.isArray(body.devices)).toBe(true)
    const text = formatDeviceList(body)
    expect(text.length).toBeGreaterThan(0)
  }, 20000)
})
