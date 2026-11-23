/** GET /api/truth-lens/runs — saved hunt directories (bundled fixture + local data root). Read-only. */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { listRuns } from "@/lib/truth-lens/runner"

export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "truth-lens" })
  if (denied) return denied
  return NextResponse.json({ ok: true, runs: listRuns() })
}
