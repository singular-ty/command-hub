export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { readTwilioWebhook } from "@/lib/phone-suite/line"
import { onTurn } from "@/lib/phone-suite/session"

/**
 * Twilio turn webhook. Authenticated by X-Twilio-Signature (HMAC-SHA1 with TWILIO_AUTH_TOKEN over
 * PUBLIC_BASE_URL + path + params) instead of the hub token, because Twilio cannot hold the hub token.
 * Reached only through the path-filtering webhook gate (scripts/phone-suite/webhook_gate.py).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
const XML = { "Content-Type": "text/xml", "Cache-Control": "no-store" }

export async function POST(req: Request) {
  const { ok, params } = await readTwilioWebhook(req)
  if (!ok) return new Response("invalid signature", { status: 403 })
  const r = await onTurn(params)
  return new Response(r.twiml, { headers: XML })
}
