export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { providerStatus } from "@/lib/llm"
import * as C from "@/lib/caller"
import { requireHubAuth } from "@/lib/security/api-auth"

/** GET /api/caller/config — mode, caps, provider readiness. Never returns secret values. */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "caller/config:GET" })
  if (authDenied) return authDenied
  const p = await providerStatus()
  const from = process.env.TWILIO_FROM_NUMBER || ""
  return NextResponse.json({
    mode: C.mode(),
    twilioConfigured: C.twilioConfigured(),
    publicBaseUrlSet: Boolean(C.publicBaseUrl()),
    mediaStreamUrl: C.mediaStreamUrl() ? C.mediaStreamUrl().replace(/\/\/([^/]+)/, (_m, h) => "//" + h.replace(/^[^.]+/, "•••")) : "",
    fromNumber: from ? C.maskNumber(from) : null,
    owner: C.ownerName(),
    disclosure: C.disclosureLine(),
    dailyCap: C.dailyCap(),
    callsToday: C.callsToday(),
    maxCallSeconds: C.maxCallSeconds(),
    active: C.activeCall(),
    llm: p.chat.filter((x) => x.configured).map((x) => x.label),
    stt: p.stt.filter((x) => x.configured).map((x) => x.label),
    tts: p.tts.filter((x) => x.configured).map((x) => x.label),
  })
}
