export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { shdlAuth, shdlBody, shdlError, shdlJson } from "@/lib/shdl/core/http"

/** POST /api/shdl/policy { kind, lane, tool?, memoryScope?, text? } — ΣC²-L dry run (no approval created). */
export async function POST(req: Request) {
  const denied = shdlAuth(req)
  if (denied) return denied
  const b = await shdlBody(req)
  const kinds = ["ask", "tool", "memory_read", "memory_write", "admin"]
  if (!b || typeof b.lane !== "string" || !kinds.includes(String(b.kind))) return shdlJson({ ok: false, error: "kind_and_lane_required" }, 400)
  try {
    const r = await getShdlEngine().evaluate({
      kind: b.kind as "ask",
      lane: b.lane,
      tool: typeof b.tool === "string" ? b.tool : null,
      memoryScope: typeof b.memoryScope === "string" ? b.memoryScope : null,
      text: typeof b.text === "string" ? b.text : null,
    })
    return shdlJson({ ok: true, dryRun: true, ...r })
  } catch (e) {
    return shdlError(e)
  }
}
