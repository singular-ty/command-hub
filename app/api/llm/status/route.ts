export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { providerStatus } from "@/lib/llm"
import { requireHubAuth } from "@/lib/security/api-auth"

/** GET /api/llm/status — which AI providers are usable. Never returns key values. */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "llm/status:GET" })
  if (authDenied) return authDenied
  return NextResponse.json(await providerStatus())
}
