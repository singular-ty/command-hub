export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"
import { requireScopedToken } from "@/lib/security/scoped-tokens"

/** POST /api/shdl/ham6 { action: read|calibrate|reset|probe } — probe = real local-model reachability check (R axis). */
export async function POST(req: Request) {
  const b = await shdlBody(req.clone())
  const action = String(b?.action ?? "read")
  // F5/N6: resetting the HAM-6 baseline undoes drift evidence → approver principal only.
  if (action === "reset") {
    const auth = requireScopedToken(req, "approve", "shdl:ham6:reset")
    if (auth.denied) return auth.denied
  } else {
    const denied = shdlAuth(req)
    if (denied) return denied
  }
  try {
    const e = getShdlEngine()
    await e.init()
    if (action === "calibrate") return shdlJson({ ok: true, baseline: e.ham6.calibrate(), ham6: e.ham6.read() })
    if (action === "reset") {
      e.ham6.resetBaseline()
      return shdlJson({ ok: true, ham6: e.ham6.read() })
    }
    if (action === "probe") return shdlJson({ ok: true, probe: await e.probe(), ham6: e.ham6.read() })
    if (action === "read") return shdlJson({ ok: true, ham6: e.ham6.read() })
    return shdlJson({ ok: false, error: "unknown_action" }, 400)
  } catch (err) {
    return shdlError(err)
  }
}
