import { afterEach, describe, expect, it } from "vitest"
import { cspConnectSources } from "@/lib/security/csp"
import { isHeimdallReader } from "@/lib/heimdall/eyes-only"

const env0 = { ...process.env }
afterEach(() => {
  process.env = { ...env0 }
})

describe("F13 CSP connect-src", () => {
  it("has no blanket https:/wss: and accepts only validated extra origins", () => {
    const base = cspConnectSources("")
    expect(base).not.toContain("https:")
    expect(base).not.toContain("wss:")
    expect(base).toContain("'self'")
    const extra = cspConnectSources("https://api.ipify.org, https: wss: *, javascript:alert(1) https://evil.com;script-src")
    expect(extra).toContain("https://api.ipify.org")
    expect(extra).not.toContain("https:")
    expect(extra).not.toContain("*")
    expect(extra.join(" ")).not.toMatch(/script-src|javascript/)
  })
  it("middleware sends the tightened header", async () => {
    const { middleware } = await import("@/middleware")
    const { NextRequest } = await import("next/server")
    const res = await middleware(new NextRequest("http://127.0.0.1:3000/"))
    const csp = res?.headers.get("content-security-policy") ?? ""
    const connect = csp.split(";").map((x) => x.trim()).find((x) => x.startsWith("connect-src")) ?? ""
    expect(connect).toContain("'self'")
    expect(connect.split(" ")).not.toContain("https:")
  })
})

describe("F15 eyes-only reader token", () => {
  it("never falls back to HEIMDALL_LOG_KEY as a bearer token", () => {
    process.env.HEIMDALL_LOG_KEY = "k".repeat(64)
    delete process.env.HEIMDALL_SUBSYSTEM_TOKEN
    expect(isHeimdallReader("k".repeat(64))).toBe(false)
  })
  it("refuses a reader token equal to the log key or shorter than 32 chars", () => {
    process.env.HEIMDALL_LOG_KEY = "k".repeat(64)
    process.env.HEIMDALL_SUBSYSTEM_TOKEN = "k".repeat(64)
    expect(isHeimdallReader("k".repeat(64))).toBe(false)
    process.env.HEIMDALL_SUBSYSTEM_TOKEN = "short"
    expect(isHeimdallReader("short")).toBe(false)
  })
  it("accepts only the distinct reader token", () => {
    process.env.HEIMDALL_LOG_KEY = "k".repeat(64)
    process.env.HEIMDALL_SUBSYSTEM_TOKEN = "r".repeat(40)
    expect(isHeimdallReader("r".repeat(40))).toBe(true)
    expect(isHeimdallReader("r".repeat(39))).toBe(false)
    expect(isHeimdallReader(null)).toBe(false)
  })
})
