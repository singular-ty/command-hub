import { type NextRequest, NextResponse } from "next/server"
import { recordWebhook, webhookSummary, type WebhookType } from "@/lib/runpod/webhook-log"
import { requireHubAuth } from "@/lib/security/api-auth"
import { requireWebhookSecret } from "@/lib/security/webhook-secret"

/**
 * RunPod webhook receiver. Records what RunPod actually POSTs (in memory, this process)
 * and reports exactly that. It does not run inference, sync, or claim a live mesh —
 * live SigPod / compute status is GET /api/sigpod. The old synthetic-mesh-node stub is
 * no longer used here.
 */
const TYPES = new Set<WebhookType>(["heartbeat", "model_response", "sync_complete"])

export async function POST(request: NextRequest) {
  // External webhook: RUNPOD_WEBHOOK_SECRET (header x-webhook-secret or ?token=). Fail closed.
  const denied = requireWebhookSecret(request, "RUNPOD_WEBHOOK_SECRET", "runpod-webhook")
  if (denied) return denied
  try {
    const body = (await request.json()) as { workerId?: unknown; type?: unknown; data?: unknown }
    const type = String(body.type || "") as WebhookType
    if (!TYPES.has(type)) {
      return NextResponse.json({ success: false, error: "Unknown webhook type" }, { status: 400 })
    }
    const receipt = recordWebhook(String(body.workerId || ""), type, body.data)
    return NextResponse.json({ success: true, recorded: receipt, note: "Recorded only; no processing beyond the receipt log." })
  } catch {
    return NextResponse.json({ success: false, error: "Invalid JSON body" }, { status: 400 })
  }
}

export async function GET(req: Request) {
  const authDenied = requireHubAuth(req, { surface: "runpod/webhook:GET" })
  if (authDenied) return authDenied
  const s = webhookSummary()
  return NextResponse.json({
    status: "receiving",
    timestamp: new Date().toISOString(),
    receipts: s.receipts,
    workersSeen: s.workersSeen,
    recent: s.recent,
    message:
      s.receipts === 0
        ? "No RunPod webhooks received by this hub process yet."
        : `${s.receipts} webhook(s) received by this hub process (in memory).`,
    liveStatus: "/api/sigpod",
  })
}
