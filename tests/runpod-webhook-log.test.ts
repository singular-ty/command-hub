import { describe, it, expect, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/runpod/webhook/route"
import { _resetWebhookLogForTests } from "@/lib/runpod/webhook-log"
import { useTestHubToken } from "./helpers/hub-auth"

const SECRET = "runpod-test-secret-0123456789"
const authedGet = () => GET(new Request("http://hub.local/api/runpod/webhook", { headers: useTestHubToken() }))

describe("/api/runpod/webhook records only real receipts", () => {
  beforeEach(() => {
    _resetWebhookLogForTests()
    process.env.RUNPOD_WEBHOOK_SECRET = SECRET
  })

  it("reports zero receipts and no workers before anything is POSTed", async () => {
    const j = await (await authedGet()).json()
    expect(j.receipts).toBe(0)
    expect(j.workersSeen).toEqual([])
    expect(j.message).toMatch(/No RunPod webhooks/)
  })

  it("records a heartbeat exactly as sent", async () => {
    const req = new NextRequest("http://hub.local/api/runpod/webhook", {
      method: "POST",
      headers: { "x-webhook-secret": SECRET },
      body: JSON.stringify({ workerId: "w-test-1", type: "heartbeat", data: { status: "running" } }),
    })
    const r = await POST(req)
    expect(r.status).toBe(200)
    const j = await (await authedGet()).json()
    expect(j.receipts).toBe(1)
    expect(j.workersSeen[0]).toMatchObject({ workerId: "w-test-1", reportedStatus: "running" })
  })

  it("rejects unknown types", async () => {
    const req = new NextRequest("http://hub.local/api/runpod/webhook", {
      method: "POST",
      headers: { "x-webhook-secret": SECRET },
      body: JSON.stringify({ workerId: "w", type: "bogus" }),
    })
    expect((await POST(req)).status).toBe(400)
  })

  it("fails closed without the webhook secret, with a wrong secret, and when unconfigured", async () => {
    const mk = (h: Record<string, string>, url = "http://hub.local/api/runpod/webhook") =>
      new NextRequest(url, { method: "POST", headers: h, body: JSON.stringify({ workerId: "w", type: "heartbeat" }) })
    expect((await POST(mk({}))).status).toBe(401)
    expect((await POST(mk({ "x-webhook-secret": "wrong-wrong-wrong-wrong" }))).status).toBe(401)
    expect((await POST(mk({}, `http://hub.local/api/runpod/webhook?token=${SECRET}`))).status).toBe(200)
    delete process.env.RUNPOD_WEBHOOK_SECRET
    expect((await POST(mk({ "x-webhook-secret": SECRET }))).status).toBe(503)
  })

  it("GET receipt log requires the hub token", async () => {
    delete process.env.HUB_API_TOKEN
    expect((await GET(new Request("http://hub.local/api/runpod/webhook"))).status).toBe(403)
  })
})
