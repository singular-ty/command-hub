export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { scanLegacyModules } from "@/lib/modules/legacy-scan"

/** GET /api/modules/legacy — real scan of components/CommandHub/legacy (stat + imports + route refs). */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "modules:legacy" })
  if (denied) return denied
  const r = scanLegacyModules()
  return NextResponse.json(r, { status: r.ok ? 200 : 500 })
}
