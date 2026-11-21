/**
 * RunPod webhook receipt log — records only what was actually POSTed to
 * /api/runpod/webhook (in memory, this process). It does not register workers,
 * invent status, or claim a mesh. Live SigPod / compute status is GET /api/sigpod.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type WebhookType = "heartbeat" | "model_response" | "sync_complete"

export interface WebhookReceipt {
  receivedAt: string
  workerId: string
  type: WebhookType
  /** Status string exactly as the sender reported it, if any. */
  reportedStatus: string | null
}

const MAX = 200
const g = globalThis as unknown as { __runpodWebhookLog?: WebhookReceipt[] }
const log = (): WebhookReceipt[] => (g.__runpodWebhookLog ??= [])

export function recordWebhook(workerId: string, type: WebhookType, data: unknown): WebhookReceipt {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>
  const r: WebhookReceipt = {
    receivedAt: new Date().toISOString(),
    workerId: String(workerId || "unknown"),
    type,
    reportedStatus: typeof d.status === "string" ? d.status : null,
  }
  const l = log()
  l.unshift(r)
  if (l.length > MAX) l.length = MAX
  return r
}

export function webhookSummary() {
  const l = log()
  const workers = new Map<string, WebhookReceipt>()
  for (const r of l) if (r.type === "heartbeat" && !workers.has(r.workerId)) workers.set(r.workerId, r)
  return {
    receipts: l.length,
    workersSeen: [...workers.values()].map((r) => ({ workerId: r.workerId, lastHeartbeatAt: r.receivedAt, reportedStatus: r.reportedStatus })),
    recent: l.slice(0, 20),
  }
}

export function _resetWebhookLogForTests() {
  g.__runpodWebhookLog = []
}
