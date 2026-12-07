export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest } from "next/server"
import { requireScopedToken } from "@/lib/security/scoped-tokens"
import { noStoreJson } from "@/lib/black-aurora/headers"
import { dropAdmin, externalDropConfig } from "@/lib/black-aurora/external-drop"

/**
 * External invites (Vercel drop site). Same gate as local invites: HUB_APPROVER_TOKEN (scope "approve").
 * GET  -> external invites + current signed release (from the drop site)
 * POST { action: "create", label?, ttlHours?, maxUses? } -> { link, code } (code shown once)
 * POST { action: "revoke", id }
 */
export async function GET(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "black-aurora-external")
  if (gate.denied) {
    gate.denied.headers.set("Cache-Control", "no-store")
    return gate.denied
  }
  const cfg = externalDropConfig()
  const r = await dropAdmin("/api/admin/invites")
  return noStoreJson({ dropUrl: cfg.ok ? cfg.url : null, ...(r.body as object) }, { status: r.status })
}

export async function POST(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "black-aurora-external")
  if (gate.denied) {
    gate.denied.headers.set("Cache-Control", "no-store")
    return gate.denied
  }
  const body = await request.json().catch(() => ({}))
  const action = String(body.action || "create")
  if (action === "revoke") {
    const id = String(body.id || "").toLowerCase()
    if (!/^[a-f0-9]{12}$/.test(id)) return noStoreJson({ ok: false, error: "bad_id" }, { status: 400 })
    const r = await dropAdmin(`/api/admin/invites/${id}`, { method: "DELETE" })
    return noStoreJson(r.body, { status: r.status })
  }
  if (action === "create") {
    const r = await dropAdmin("/api/admin/invites", {
      method: "POST",
      body: {
        label: String(body.label || "external").slice(0, 80),
        ttlHours: body.ttlHours == null ? 48 : Number(body.ttlHours),
        maxUses: body.maxUses == null ? 1 : Number(body.maxUses),
      },
    })
    return noStoreJson(r.body, { status: r.status })
  }
  return noStoreJson({ ok: false, error: "unknown_action" }, { status: 400 })
}
