import { describe, it, expect, beforeEach } from "vitest"
import { NextRequest } from "next/server"
import { GET, POST } from "@/app/api/runpod/webhook/route"
import { _resetWebhookLogForTests } from "@/lib/runpod/webhook-log"

describe("/api/runpod/webhook records only real receipts", () => {
  beforeEach(() => _resetWebhookLogForTests())

  it("reports zero receipts and no workers before anything is POSTed", async () => {
    const j = await (await GET()).json()
    expect(j.receipts).toBe(0)
    expect(j.workersSeen).toEqual([])
    expect(j.message).toMatch(/No RunPod webhooks/)
  })

  it("records a heartbeat exactly as sent", async () => {
    const req = new NextRequest("http://hub.local/api/runpod/webhook", {
      method: "POST",
      body: JSON.stringify({ workerId: "w-test-1", type: "heartbeat", data: { status: "running" } }),
    })
    const r = await POST(req)
    expect(r.status).toBe(200)
    const j = await (await GET()).json()
    expect(j.receipts).toBe(1)
    expect(j.workersSeen[0]).toMatchObject({ workerId: "w-test-1", reportedStatus: "running" })
  })

  it("rejects unknown types", async () => {
    const req = new NextRequest("http://hub.local/api/runpod/webhook", {
      method: "POST",
      body: JSON.stringify({ workerId: "w", type: "bogus" }),
    })
    expect((await POST(req)).status).toBe(400)
  })
})
