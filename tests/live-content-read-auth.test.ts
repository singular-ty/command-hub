import { describe, it, expect, afterEach } from "vitest"
import { NextRequest } from "next/server"
import { GET } from "@/app/api/live/[module]/route"

// Content reads under /api/live/* used to be unauthenticated GETs (vault note bodies,
// file previews, shell session output, stored messages, generated reports).
describe("GET /api/live/* content reads need the hub token", () => {
  const prev = { ...process.env }
  const TOKEN = "t-live-read-test-token-0123456789"
  afterEach(() => {
    process.env = { ...prev }
  })
  const call = (module: string, query: string, headers: Record<string, string> = {}) =>
    GET(new NextRequest(`http://hub.local/api/live/${module}?${query}`, { headers }), {
      params: Promise.resolve({ module }),
    })

  const cases: Array<[string, string]> = [
    ["vault", "read=1&path=anything.md"],
    ["obsidian", "read=true&path=anything.md"],
    ["fs", "preview=/etc/hostname"],
    ["shell", "session=s-test"],
    ["messages", "limit=5"],
    ["reports", "name=report.md"],
  ]

  for (const [module, query] of cases) {
    it(`${module}?${query} → 401 without a token`, async () => {
      process.env.HUB_API_TOKEN = TOKEN
      const res = await call(module, query)
      expect(res.status).toBe(401)
      const j = await res.json()
      expect(j.ok).toBe(false)
      expect(String(j.error)).toMatch(/HUB_API_TOKEN/)
    })
    it(`${module}?${query} → 401 with a wrong token`, async () => {
      process.env.HUB_API_TOKEN = TOKEN
      const res = await call(module, query, { Authorization: "Bearer wrong" })
      expect(res.status).toBe(401)
    })
  }

  it("fails closed when no token is configured", async () => {
    delete process.env.HUB_API_TOKEN
    delete process.env.OPERATOR_API_TOKEN
    delete process.env.HEIMDALL_API_KEY
    const res = await call("vault", "read=1&path=x.md")
    expect([401, 403, 503]).toContain(res.status)
  })

  it("a correct token passes the gate (vault note read reaches the reader)", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const res = await call("vault", "read=1&path=__definitely_missing__.md", { Authorization: `Bearer ${TOKEN}` })
    expect(res.status).not.toBe(401)
  })

  it("system facts and listings stay open (sys snapshot, vault listing)", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const sys = await call("health", "")
    expect(sys.status).toBe(200)
    const list = await call("vault", "")
    expect(list.status).not.toBe(401)
  })
})
