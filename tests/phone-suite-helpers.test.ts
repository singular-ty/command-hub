/**
 * Phone Suite pure helpers: on-device `ls -la` parsing, device path joins, logcat level/search,
 * honest failure messages, Bearer header helper, logcat filter builder, upload name sanitiser.
 */
import { describe, expect, it } from "vitest"
import { filterLogLines, formatBytes, joinDevicePath, logLevelOf, parentDevicePath, parseLsLa } from "@/lib/phonesuite/device-files"
import { adbHeaders, describeAdbFailure } from "@/lib/phonesuite/adb-client"
import { LabInputError, buildLogcatFilter, safeUploadName } from "@/lib/phonesuite/adb-route-guard"

describe("parseLsLa", () => {
  it("parses toybox output: dirs first, symlinks split, . and .. skipped", () => {
    const raw = [
      "total 24",
      "drwxrwx--x  4 root sdcard_rw 3488 2026-11-20 10:01 .",
      "drwx--x--x  4 root sdcard_rw 3488 2026-11-20 10:01 ..",
      "-rw-rw----  1 u0_a1 sdcard_rw 2048 2026-11-21 09:00 report final.pdf",
      "lrwxrwxrwx  1 root root 21 2026-11-19 08:00 sdcard -> /storage/self/primary",
      "drwxrwx--x  2 root sdcard_rw 3488 2026-11-22 11:00 DCIM",
    ].join("\n")
    const e = parseLsLa(raw)
    expect(e.map((x) => x.name)).toEqual(["DCIM", "report final.pdf", "sdcard"])
    expect(e[1]).toMatchObject({ type: "file", size: 2048, owner: "u0_a1", modified: "2026-11-21 09:00" })
    expect(e[2]).toMatchObject({ type: "link", linkTarget: "/storage/self/primary" })
  })
  it("returns [] for error output instead of inventing entries", () => {
    expect(parseLsLa("ls: /data: Permission denied")).toEqual([])
    expect(parseLsLa("")).toEqual([])
  })
})

describe("device paths", () => {
  it("joins and walks up without traversal", () => {
    expect(joinDevicePath("/sdcard/", "DCIM")).toBe("/sdcard/DCIM")
    expect(() => joinDevicePath("/sdcard", "..")).toThrow()
    expect(() => joinDevicePath("/sdcard", "a/b")).toThrow()
    expect(parentDevicePath("/sdcard/DCIM")).toBe("/sdcard")
    expect(parentDevicePath("/sdcard")).toBe("/")
    expect(parentDevicePath("/")).toBe("/")
  })
  it("formats sizes", () => {
    expect(formatBytes(null)).toBe("—")
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(2048)).toBe("2.0 KB")
  })
})

describe("logcat helpers", () => {
  const lines = ["11-24 01:02:03.456 E/AndroidRuntime( 99): FATAL EXCEPTION", "11-24 01:02:04.000 I/ActivityManager( 1): Start proc", "--------- beginning of main"]
  it("reads the priority letter from -v time lines", () => {
    expect(lines.map(logLevelOf)).toEqual(["E", "I", null])
  })
  it("filters case-insensitively and returns all lines for an empty query", () => {
    expect(filterLogLines(lines, "fatal")).toEqual([lines[0]])
    expect(filterLogLines(lines, "  ")).toEqual(lines)
  })
  it("builds validated filter specs", () => {
    expect(buildLogcatFilter("", "")).toEqual([])
    expect(buildLogcatFilter("", "e")).toEqual(["*:E"])
    expect(buildLogcatFilter("ActivityManager", "")).toEqual(["ActivityManager:V", "*:S"])
    expect(() => buildLogcatFilter("x y", "")).toThrow(LabInputError)
    expect(() => buildLogcatFilter("", "Q")).toThrow(LabInputError)
  })
})

describe("client auth + honest failure text", () => {
  it("adds Bearer only when a token is present", () => {
    expect(adbHeaders("")).toEqual({})
    expect(adbHeaders(" t0k ", true)).toEqual({ "Content-Type": "application/json", Authorization: "Bearer t0k" })
  })
  it("maps route errors to operator-facing reasons", () => {
    expect(describeAdbFailure(403, { error: "forbidden_secure_mode" })).toMatch(/HUB_API_TOKEN/)
    expect(describeAdbFailure(401, null)).toMatch(/token rejected/i)
    expect(describeAdbFailure(404, { error: "device_unavailable", detail: "Device x not found" })).toMatch(/^No device/)
    expect(describeAdbFailure(503, { error: "adb_not_installed", detail: "adb is not installed" })).toMatch(/not installed/)
    expect(describeAdbFailure(500, null)).toBe("Request failed (HTTP 500)")
  })
})

describe("safeUploadName", () => {
  it("reduces to a basename and enforces extension", () => {
    expect(safeUploadName("../../etc/passwd")).toBe("passwd")
    expect(safeUploadName("C:\\x\\my app.apk", ".apk")).toBe("my_app.apk")
    expect(safeUploadName(".hidden")).toBe("hidden")
    expect(() => safeUploadName("notes.txt", ".apk")).toThrow(LabInputError)
    expect(() => safeUploadName("")).toThrow(LabInputError)
  })
})
