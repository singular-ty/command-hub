export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { shdlAuth, shdlBody, shdlJson } from "@/lib/shdl/core/http"
import { PqInputError, describe, runAction } from "@/lib/shdl/photonic/service"

/**
 * /api/shdl/photon-qudit — Photon-Qudit Gate software layer.
 * GET: rails, phases, alphabet, maturity labels. POST {action}: encode | decode | verify | spectral |
 * sigil_encode | sigil_decode | channel | simulate. All values computed in-request by lib/shdl/photonic;
 * channel output is SIMULATED and spectral messages are fixture:true. Hub auth required.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export async function GET(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  return shdlJson(describe())
}

export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  if (!b) return shdlJson({ ok: false, error: "json_body_required" }, 400)
  try {
    const r = runAction(b) as Record<string, unknown>
    return shdlJson(r, r.ok === false ? 422 : 200)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return shdlJson({ ok: false, error: msg }, e instanceof PqInputError ? 400 : 422)
  }
}
