export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlError, shdlJson } from "@/lib/shdl/core/http"

/** GET /api/shdl — live SHDL snapshot (lanes, optical, ΣC²-L, HAM-6, FDCE, events). Measured values only. */
export async function GET(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  try {
    return shdlJson(await getShdlEngine().snapshot())
  } catch (e) {
    return shdlError(e)
  }
}
