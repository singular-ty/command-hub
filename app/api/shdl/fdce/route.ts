export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"
import { requireScopedToken } from "@/lib/security/scoped-tokens"

/** POST /api/shdl/fdce { action: step|run|release } — release = Commander override (authenticated hub-token holder). */
export async function POST(req: Request) {
  const b = await shdlBody(req.clone())
  const action = String(b?.action ?? "")
  // F5/N6: release undoes containment → approver principal only. step/run → hub token.
  if (action === "release") {
    const auth = requireScopedToken(req, "approve", "shdl:fdce:release")
    if (auth.denied) return auth.denied
  } else {
    const denied = shdlAuth(req)
    if (denied) return denied
  }
  try {
    const e = getShdlEngine()
    await e.init()
    if (action === "step") return shdlJson({ ok: true, state: e.fdce.step(), fdce: e.fdce.snapshot() })
    if (action === "run") return shdlJson({ ok: true, transitions: e.fdce.run(), fdce: e.fdce.snapshot() })
    if (action === "release") return shdlJson({ ok: e.fdce.release("principal:approver"), fdce: e.fdce.snapshot() })
    return shdlJson({ ok: false, error: "unknown_action" }, 400)
  } catch (err) {
    return shdlError(err)
  }
}
