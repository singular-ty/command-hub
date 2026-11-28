export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"
import { isSelfApproval, requireScopedToken } from "@/lib/security/scoped-tokens"

/**
 * GET  /api/shdl/approvals                       — Commander approval queue
 * POST /api/shdl/approvals { id, decision: approve|reject } — decided ONLY by the approver principal
 *   (HUB_APPROVER_TOKEN, scope "approve"; N6). The hub token can request but never decide, and the
 *   requesting principal can never approve its own request.
 */
export async function GET(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const e = getShdlEngine()
  await e.init()
  return shdlJson({ ok: true, ...e.sigma.snapshot() })
}

export async function POST(req: Request) {
  const auth = requireScopedToken(req, "approve", "shdl:approvals")
  if (auth.denied) return auth.denied
  const by = `principal:${auth.principal.id}`
  const b = await shdlBody(req)
  if (!b || typeof b.id !== "string" || (b.decision !== "approve" && b.decision !== "reject")) return shdlJson({ ok: false, error: "id_and_decision_required" }, 400)
  try {
    const e = getShdlEngine()
    await e.init()
    const cur = e.sigma.approvals.get(b.id)
    if (!cur) return shdlJson({ ok: false, error: "not_found" }, 404)
    if (b.decision === "approve" && isSelfApproval(cur.requestedBy, by)) return shdlJson({ ok: false, error: "self_approval_refused" }, 403)
    const r = e.sigma.approvals.decide(b.id, b.decision === "approve", by)
    if (!r) return shdlJson({ ok: false, error: "not_found" }, 404)
    return shdlJson({ ok: r.status === (b.decision === "approve" ? "approved" : "rejected"), approval: r })
  } catch (err) {
    return shdlError(err)
  }
}
