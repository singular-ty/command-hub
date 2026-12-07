export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest } from "next/server"
import { requireScopedToken } from "@/lib/security/scoped-tokens"
import { json } from "@/lib/aurora/http"
import { listPods, nodeHandle, probePod, removePod, savePod } from "@/lib/aurora/pods"

/** GET — list hub nodes with live health (approver). */
export async function GET(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "aurora-pods")
  if (gate.denied) return gate.denied
  const pods = await Promise.all(listPods().map((p) => probePod(p)))
  return json({ ok: true, self: nodeHandle(), pods })
}

/** POST {action:add|remove, handle, url} (approver). */
export async function POST(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "aurora-pods")
  if (gate.denied) return gate.denied
  const body = await request.json().catch(() => ({}))
  if (body.action === "remove") return json({ ok: removePod(String(body.handle || "")) })
  const r = savePod(String(body.handle || ""), String(body.url || ""))
  return json(r, r.ok ? 201 : 400)
}
