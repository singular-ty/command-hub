export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest } from "next/server"
import { requireScopedToken } from "@/lib/security/scoped-tokens"
import { noStoreJson } from "@/lib/black-aurora/headers"
import { listInvitesDetailed } from "@/lib/black-aurora/invites"

/** GET — real activity report for one invite (approver). Never returns the code, hash or grant. */
export async function GET(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = requireScopedToken(request, "approve", "black-aurora-report")
  if (gate.denied) return gate.denied
  const { id } = await ctx.params
  const inv = listInvitesDetailed().find((i) => i.id === String(id).toLowerCase() || i.code === id)
  if (!inv) return noStoreJson({ ok: false, error: "not_found" }, { status: 404 })
  return noStoreJson({ ok: true, report: inv, generatedAt: new Date().toISOString() })
}
