/**
 * Shared-secret check for inbound third-party webhooks (route-auth sweep 2026-11-27).
 * The secret comes from an env var; it is accepted in the x-webhook-secret header or a
 * ?token= query parameter (for providers that can only call a URL). FAIL CLOSED when unset.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash, timingSafeEqual } from "crypto"
import { NextResponse } from "next/server"
import { recordFailedApiAuth } from "@/lib/security/ids-status"

export function webhookSecretMatches(presented: string | null | undefined, expected: string): boolean {
  if (!presented) return false
  const a = createHash("sha256").update(presented).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}

export function requireWebhookSecret(req: Request, envName: string, surface: string): NextResponse | null {
  const expected = process.env[envName]?.trim()
  if (!expected || expected.length < 16) {
    return NextResponse.json({ ok: false, error: "webhook_secret_unconfigured", detail: `Set ${envName} (>=16 chars).` }, { status: 503 })
  }
  let presented = req.headers.get("x-webhook-secret")
  if (!presented) {
    try {
      presented = new URL(req.url).searchParams.get("token")
    } catch {
      presented = null
    }
  }
  if (!webhookSecretMatches(presented, expected)) {
    recordFailedApiAuth(`${surface}:bad_webhook_secret`)
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 })
  }
  return null
}
