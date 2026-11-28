export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"
import { identifyPrincipal } from "@/lib/security/scoped-tokens"

/** POST /api/shdl/ask { query, lane?, approvalId?, forceModel? } — brain-hemisphere ask through C³-L + ΣC²-L + HAM-6 + FDCE. */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  if (!b || typeof b.query !== "string") return shdlJson({ ok: false, error: "query_required" }, 400)
  if (b.query.length > 8000) return shdlJson({ ok: false, error: "query_too_long" }, 413)
  try {
    const r = await getShdlEngine().ask({
      query: b.query,
      lane: typeof b.lane === "string" ? b.lane : null,
      approvalId: typeof b.approvalId === "string" ? b.approvalId : null,
      forceModel: b.forceModel === true,
      // N6/N10: actor is the authenticated principal, never caller-supplied.
      actor: `principal:${identifyPrincipal(req)?.id ?? "hub"}`,
    })
    const status = r.stage === "answered" ? (r.ok ? 200 : 503) : r.stage === "approval_required" ? 202 : r.stage === "brain_error" ? 500 : 403
    return shdlJson({ ...r }, status)
  } catch (e) {
    return shdlError(e)
  }
}
