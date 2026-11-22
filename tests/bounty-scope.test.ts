/**
 * osec5 — bug-bounty scope matcher (fail-closed). Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import { inScope, normalizeAsset, partitionTargets } from "@/lib/bounty/scope"

const SCOPE = ["app.example.com", "*.api.example.com", "10.0.0.0/24", "203.0.113.9", "https://portal.example.org/login", "!admin.api.example.com"]

describe("normalizeAsset", () => {
  it("reduces URLs, ports, paths, case, trailing dot", () => {
    expect(normalizeAsset("HTTPS://App.Example.com:8443/x?y")).toBe("app.example.com")
    expect(normalizeAsset("app.example.com:443/path")).toBe("app.example.com")
    expect(normalizeAsset("example.com.")).toBe("example.com")
    expect(normalizeAsset("   ")).toBe("")
  })
})

describe("inScope", () => {
  it("plain host is exact — no implicit subdomains or parents", () => {
    expect(inScope(SCOPE, "app.example.com")).toBe(true)
    expect(inScope(SCOPE, "https://app.example.com/login")).toBe(true)
    expect(inScope(SCOPE, "dev.app.example.com")).toBe(false)
    expect(inScope(SCOPE, "example.com")).toBe(false)
    expect(inScope(SCOPE, "app.example.com.evil.net")).toBe(false)
  })
  it("wildcards match subdomains, not the apex or look-alikes", () => {
    expect(inScope(SCOPE, "v2.api.example.com")).toBe(true)
    expect(inScope(SCOPE, "a.b.api.example.com")).toBe(true)
    expect(inScope(SCOPE, "api.example.com")).toBe(false)
    expect(inScope(SCOPE, "evilapi.example.com")).toBe(false)
  })
  it("'!' exclusions beat includes", () => {
    expect(inScope(SCOPE, "admin.api.example.com")).toBe(false)
  })
  it("IPv4 exact + CIDR", () => {
    expect(inScope(SCOPE, "10.0.0.77")).toBe(true)
    expect(inScope(SCOPE, "10.0.1.1")).toBe(false)
    expect(inScope(SCOPE, "203.0.113.9")).toBe(true)
    expect(inScope(SCOPE, "203.0.113.10")).toBe(false)
    expect(inScope(["0.0.0.0/0"], "8.8.8.8")).toBe(true)
    expect(inScope(["10.0.0.0/33"], "10.0.0.1")).toBe(false)
    expect(inScope(SCOPE, "999.0.0.1")).toBe(false)
  })
  it("URL scope entries reduce to host", () => {
    expect(inScope(SCOPE, "portal.example.org")).toBe(true)
  })
  it("empty scope or junk target never matches", () => {
    expect(inScope([], "app.example.com")).toBe(false)
    expect(inScope(SCOPE, "")).toBe(false)
    expect(inScope(SCOPE, "http://[::1")).toBe(false)
  })
})

describe("partitionTargets", () => {
  it("splits in / out", () => {
    expect(partitionTargets(SCOPE, ["app.example.com", "admin.api.example.com", "10.0.0.5"])).toEqual({
      inScope: ["app.example.com", "10.0.0.5"],
      outOfScope: ["admin.api.example.com"],
    })
  })
})
