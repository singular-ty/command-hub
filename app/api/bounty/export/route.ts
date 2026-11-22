export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { getBounty, getEngagementForBounty } from "@/lib/bounty/store"
import { buildBountyExport, exportFilename, renderBountyMarkdown } from "@/lib/bounty/export"

/**
 * Bug-bounty report export (osec5). Hub-auth gated like /api/offsec/report because it
 * includes engagement client / scope / findings. GET ?id=<submission>&format=md|json
 */
export async function GET(req: NextRequest) {
  const denied = requireHubAuth(req, { surface: "bounty:export" })
  if (denied) return denied
  const id = (req.nextUrl.searchParams.get("id") || "").trim()
  const format = req.nextUrl.searchParams.get("format") === "json" ? "json" : "md"
  if (!/^[0-9a-f-]{8,64}$/i.test(id)) {
    return NextResponse.json({ ok: false, error: "valid id required" }, { status: 400 })
  }
  const sub = getBounty(id)
  if (!sub) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 })
  const x = buildBountyExport(sub, getEngagementForBounty(sub))
  if (format === "json") {
    return new NextResponse(JSON.stringify({ ok: true, ...x }, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${exportFilename(sub, "json")}"`,
      },
    })
  }
  return new NextResponse(renderBountyMarkdown(x), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": `attachment; filename="${exportFilename(sub, "md")}"`,
    },
  })
}
