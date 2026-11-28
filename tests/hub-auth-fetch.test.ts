import { describe, expect, it } from "vitest"
import { shouldAttachHubToken, withHubToken } from "@/lib/client/hub-auth-fetch"

const O = "http://127.0.0.1:3100"
describe("browser hub-token attach (route-auth sweep)", () => {
  it("attaches only to same-origin /api/*", () => {
    expect(shouldAttachHubToken("/api/modules", O)).toBe(true)
    expect(shouldAttachHubToken(`${O}/api/x`, O)).toBe(true)
    expect(shouldAttachHubToken("/modules", O)).toBe(false)
    expect(shouldAttachHubToken("https://evil.example/api/x", O)).toBe(false)
    expect(shouldAttachHubToken("//evil.example/api/x", O)).toBe(false)
  })
  it("adds the bearer header, never overrides an explicit one, no-ops without a token", () => {
    const a = withHubToken("/api/x", undefined, "tok", O)
    expect(new Headers(a?.headers).get("authorization")).toBe("Bearer tok")
    const b = withHubToken("/api/x", { headers: { authorization: "Bearer other" } }, "tok", O)
    expect(new Headers(b?.headers).get("authorization")).toBe("Bearer other")
    expect(withHubToken("/api/x", undefined, "", O)).toBeUndefined()
    expect(withHubToken("https://evil.example/api/x", undefined, "tok", O)).toBeUndefined()
  })
})

describe("browser shim content-type", () => {
  it("labels same-origin string bodies as JSON so the CSRF gate accepts them", () => {
    const r = withHubToken("/api/x", { method: "POST", body: "{}" }, "", O)
    expect(new Headers(r?.headers).get("content-type")).toBe("application/json")
    const keep = withHubToken("/api/x", { method: "POST", body: "a=1", headers: { "content-type": "application/x-www-form-urlencoded" } }, "", O)
    expect(keep?.headers).toEqual({ "content-type": "application/x-www-form-urlencoded" })
  })
})
