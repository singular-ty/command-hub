export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/** POST /api/shdl/fdce { action: step|run|release } — release = Commander override (authenticated hub-token holder). */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  const action = String(b?.action ?? "")
  try {
    const e = getShdlEngine()
    await e.init()
    if (action === "step") return shdlJson({ ok: true, state: e.fdce.step(), fdce: e.fdce.snapshot() })
    if (action === "run") return shdlJson({ ok: true, transitions: e.fdce.run(), fdce: e.fdce.snapshot() })
    if (action === "release") return shdlJson({ ok: e.fdce.release("commander:hub-token"), fdce: e.fdce.snapshot() })
    return shdlJson({ ok: false, error: "unknown_action" }, 400)
  } catch (err) {
    return shdlError(err)
  }
}
