import { describe, it, expect, afterEach } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/live/[module]/route"

// GET /api/live/db?sql=… used to run any SQL (including writes) without a token.
describe("GET /api/live/db SQL needs the hub token", () => {
  const prev = { ...process.env }
  afterEach(() => {
    process.env = { ...prev }
  })
  const call = (url: string, headers: Record<string, string> = {}) =>
    GET(new NextRequest(url, { headers }), { params: Promise.resolve({ module: "db" }) })

  it("rejects SQL without a token (401) and never runs it", async () => {
    process.env.HUB_API_TOKEN = "t-live-db-test-token-0123456789"
    const res = await call("http://hub.local/api/live/db?sql=DELETE%20FROM%20hub_events")
    expect(res.status).toBe(401)
    const j = await res.json()
    expect(j.ok).toBe(false)
  })

  it("rejects SQL with a wrong token", async () => {
    process.env.HUB_API_TOKEN = "t-live-db-test-token-0123456789"
    const res = await call("http://hub.local/api/live/vault-streams?sql=SELECT%201", { Authorization: "Bearer wrong" })
    expect(res.status).toBe(401)
  })
})
