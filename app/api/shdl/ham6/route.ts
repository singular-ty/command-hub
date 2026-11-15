export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/** POST /api/shdl/ham6 { action: read|calibrate|reset|probe } — probe = real local-model reachability check (R axis). */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  const action = String(b?.action ?? "read")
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
