/**
 * Unauthenticated calls to privileged hub APIs must be 401 when HUB_API_TOKEN is set.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, expectUnauthorized } from "./helpers"

test.describe("unauthenticated API (HUB_API_TOKEN configured)", () => {
  test("POST /api/nex without a token is 401", async () => {
    const r = await api("/api/nex", {
      token: false,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "turn", text: "should not run", privacy: "local-only" }),
    })
    await expectUnauthorized(r)
    expect(r.json.surface).toBe("nex:turn")
  })

  test("GET /api/brain/runtime without a token is 401", async () => {
    const r = await api("/api/brain/runtime", { token: false })
    await expectUnauthorized(r)
  })

  test("GET /api/shdl without a token is 401", async () => {
    const r = await api("/api/shdl", { token: false })
    await expectUnauthorized(r)
  })

  test("POST /api/sigpod add_node without a token is 401", async () => {
    const r = await api("/api/sigpod", {
      token: false,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "add_node", id: "e2e-must-not-create", baseUrl: "http://127.0.0.1:9" }),
    })
    await expectUnauthorized(r)
    expect(String(r.json.surface ?? "")).toMatch(/sigpod:add_node/)
  })

  test("POST /api/sigpod refresh without a token is 401", async () => {
    // refresh (and POST status) trigger live node/runtime probes; GET /api/sigpod stays an unauthenticated read.
    const r = await api("/api/sigpod", {
      token: false,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "refresh" }),
    })
    await expectUnauthorized(r)
    expect(String(r.json.surface ?? "")).toMatch(/sigpod:refresh/)
    const read = await api("/api/sigpod", { token: false })
    expect(read.status, `GET /api/sigpod must remain an unauthenticated status read: ${JSON.stringify(read.json)}`).toBe(200)
  })
})
