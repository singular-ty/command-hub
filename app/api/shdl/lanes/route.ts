export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/** POST /api/shdl/lanes { action: assign, text, lane? } | { action: recenter, lane } */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  try {
    const e = getShdlEngine()
    await e.init()
    if (b?.action === "assign" && typeof b.text === "string") return shdlJson({ ok: true, assignment: await e.c3l.assign(b.text, typeof b.lane === "string" ? b.lane : null) })
    if (b?.action === "recenter" && typeof b.lane === "string") {
      if (!e.c3l.getLane(b.lane) && b.lane !== "lambda_tier") return shdlJson({ ok: false, error: "unknown_lane" }, 404)
      return shdlJson({ ok: true, ...e.c3l.recenter(b.lane, "operator") })
    }
    return shdlJson({ ok: false, error: "unknown_action" }, 400)
  } catch (err) {
    return shdlError(err)
  }
}
