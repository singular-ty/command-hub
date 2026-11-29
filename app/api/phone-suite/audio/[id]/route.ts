export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { isHubAuthorized } from "@/lib/security/api-auth"
import { getClip, verifyClipSig } from "@/lib/phone-suite/audio-store"

/**
 * GET /api/phone-suite/audio/<32-hex id>?exp=&sig= — one short-lived TTS clip for Twilio <Play>.
 * Twilio cannot send the hub token, so the URL itself is the credential: an HMAC-SHA256 capability
 * (random per-install key, 10-minute expiry). An operator holding the hub token may also fetch it.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
function clipGuard(req: Request, id: string): boolean {
  const u = new URL(req.url)
  return verifyClipSig(id, u.searchParams.get("exp"), u.searchParams.get("sig")) || isHubAuthorized(req)
}

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  if (!clipGuard(req, String(id || ""))) return new Response("forbidden", { status: 403 })
  const clip = getClip(String(id || ""))
  if (!clip) return new Response("not found", { status: 404 })
  return new Response(clip as unknown as BodyInit, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } })
}
