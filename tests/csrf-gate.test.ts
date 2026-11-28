/** Compromise audit 2026-11-27 (a): cross-site / content-type gate for mutating /api calls. */
import { describe, expect, it } from "vitest"
import { NextRequest } from "next/server"
import { checkCsrf, parseAllowedOrigins } from "@/lib/security/csrf"
import { middleware } from "@/middleware"

const SELF = "http://127.0.0.1:3100"
const H = (h: Record<string, string>) => new Headers(h)
const chk = (method: string, pathname: string, h: Record<string, string>) =>
  checkCsrf({ method, pathname, selfOrigin: SELF, headers: H(h), allowedOrigins: parseAllowedOrigins(undefined) })

describe("checkCsrf", () => {
  it("refuses the classic text/plain cross-site POST to dev-operator", () => {
    expect(chk("POST", "/api/dev-operator", { origin: "https://evil.example", "content-type": "text/plain;charset=UTF-8", "sec-fetch-site": "cross-site" }).ok).toBe(false)
    expect(chk("POST", "/api/dev-operator", { "content-type": "text/plain" })).toEqual({ ok: false, reason: "content_type_not_allowed:text/plain" })
  })
  it("refuses another localhost port (same-site) and a null origin", () => {
    expect(chk("POST", "/api/x", { "sec-fetch-site": "same-site", "content-type": "application/json" }).ok).toBe(false)
    expect(chk("POST", "/api/x", { origin: "http://127.0.0.1:8080", "content-type": "application/json" })).toEqual({ ok: false, reason: "origin_not_allowed" })
    expect(chk("POST", "/api/x", { origin: "null", "content-type": "application/json" }).ok).toBe(false)
  })
  it("allows same-origin JSON, header-less agents, bodyless DELETE and reads", () => {
    expect(chk("POST", "/api/x", { origin: SELF, "sec-fetch-site": "same-origin", "content-type": "application/json" }).ok).toBe(true)
    expect(chk("POST", "/api/x", { "content-type": "application/json; charset=utf-8" }).ok).toBe(true)
    expect(chk("DELETE", "/api/x", {}).ok).toBe(true)
    expect(chk("GET", "/api/x", { origin: "https://evil.example" }).ok).toBe(true)
    expect(chk("POST", "/api/x", { origin: "tauri://localhost", "content-type": "application/json" }).ok).toBe(true)
  })
  it("multipart only on upload routes, urlencoded only on Twilio webhooks", () => {
    expect(chk("POST", "/api/adb/push", { "content-type": "multipart/form-data; boundary=x" }).ok).toBe(true)
    expect(chk("POST", "/api/dev-operator", { "content-type": "multipart/form-data; boundary=x" }).ok).toBe(false)
    expect(chk("POST", "/api/caller/twiml", { "content-type": "application/x-www-form-urlencoded" }).ok).toBe(true)
    expect(chk("POST", "/api/dev-operator", { "content-type": "application/x-www-form-urlencoded" }).ok).toBe(false)
  })
})

describe("middleware wiring", () => {
  it("returns 403 for a cross-site mutating request before the route runs", async () => {
    const res = middleware(new NextRequest(`${SELF}/api/dev-operator`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "text/plain" }, body: "{}" }))
    expect(res.status).toBe(403)
    expect((await res.json()).error).toBe("cross_site_request_refused")
  })
  it("passes a same-origin JSON request through", () => {
    const res = middleware(new NextRequest(`${SELF}/api/dev-operator`, { method: "POST", headers: { origin: SELF, "content-type": "application/json" }, body: "{}" }))
    expect(res.status).toBe(200)
  })
})

describe("loopback aliases", () => {
  it("127.0.0.1 / localhost / [::1] on the same port are one origin; other ports are not", () => {
    expect(chk("POST", "/api/x", { origin: "http://localhost:3100", "content-type": "application/json" }).ok).toBe(true)
    expect(chk("POST", "/api/x", { origin: "http://[::1]:3100", "content-type": "application/json" }).ok).toBe(true)
    expect(chk("POST", "/api/x", { origin: "http://localhost:3101", "content-type": "application/json" }).ok).toBe(false)
  })
})
