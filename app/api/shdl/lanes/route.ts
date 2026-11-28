export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"
import { requireScopedToken } from "@/lib/security/scoped-tokens"

/** POST /api/shdl/lanes { action: assign, text, lane? } | { action: recenter, lane } */
export async function POST(req: Request) {
  const b = await shdlBody(req.clone())
  // F5/N6: recenter clears lane drift → approver principal only. assign → hub token.
  if (b?.action === "recenter") {
    const auth = requireScopedToken(req, "approve", "shdl:lanes:recenter")
    if (auth.denied) return auth.denied
  } else {
    const denied = shdlAuth(req)
    if (denied) return denied
  }
  try {
    const e = getShdlEngine()
    await e.init()
    if (b?.action === "assign" && typeof b.text === "string") return shdlJson({ ok: true, assignment: await e.c3l.assign(b.text, typeof b.lane === "string" ? b.lane : null) })
    if (b?.action === "recenter" && typeof b.lane === "string") {
      if (!e.c3l.getLane(b.lane) && b.lane !== "lambda_tier") return shdlJson({ ok: false, error: "unknown_lane" }, 404)
      return shdlJson({ ok: true, ...e.c3l.recenter(b.lane, "principal:approver") })
    }
    return shdlJson({ ok: false, error: "unknown_action" }, 400)
  } catch (err) {
    return shdlError(err)
  }
}
