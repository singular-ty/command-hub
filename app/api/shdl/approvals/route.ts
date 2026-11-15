export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/**
 * GET  /api/shdl/approvals                       — Commander approval queue
 * POST /api/shdl/approvals { id, decision: approve|reject } — decided by the authenticated hub-token holder
 */
export async function GET(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const e = getShdlEngine()
  await e.init()
  return shdlJson({ ok: true, ...e.sigma.snapshot() })
}

export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  if (!b || typeof b.id !== "string" || (b.decision !== "approve" && b.decision !== "reject")) return shdlJson({ ok: false, error: "id_and_decision_required" }, 400)
  try {
    const e = getShdlEngine()
    await e.init()
    const r = e.sigma.approvals.decide(b.id, b.decision === "approve", "commander:hub-token")
    if (!r) return shdlJson({ ok: false, error: "not_found" }, 404)
    return shdlJson({ ok: r.status === (b.decision === "approve" ? "approved" : "rejected"), approval: r })
  } catch (err) {
    return shdlError(err)
  }
}
