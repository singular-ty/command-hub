export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/**
 * POST /api/shdl/optical — λ-tier optical drift message (Phase 9 proposed interface).
 * Fixture messages (fixture:true) are rejected by the live engine. No sensor feeds this yet.
 */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  if (!b) return shdlJson({ ok: false, error: "json_body_required" }, 400)
  try {
    const r = await getShdlEngine().ingestOptical(b)
    return shdlJson({ ...r }, r.ok ? 200 : 422)
  } catch (e) {
    return shdlError(e)
  }
}
