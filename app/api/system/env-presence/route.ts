export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { envPresence } from "@/lib/system/env-presence"

/**
 * GET /api/system/env-presence — which allowlisted server env vars are set.
 * Returns booleans only, never values. Lets browser-side checks (the autonomy tester)
 * report real server configuration instead of reading `process.env` in the browser,
 * where non-NEXT_PUBLIC vars are always undefined.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export async function GET() {
  return NextResponse.json({ ok: true, present: envPresence(), checkedAt: new Date().toISOString() })
}
