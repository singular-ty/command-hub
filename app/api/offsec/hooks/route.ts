export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { detectHookEnvironment, resolveHooks } from "@/lib/offsec/hooks"

/** OS / browser hook points (osec5). Read-only detection; hub-auth gated; no client input; installs nothing. */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "offsec:hooks" })
  if (denied) return denied
  const env = await detectHookEnvironment()
  return NextResponse.json({
    ok: true,
    platform: process.platform,
    hooks: resolveHooks(env),
    note: "Read-only detection. The hub installs no OS or browser hooks; commands are copy-only.",
    lattice_sync: false,
  })
}
