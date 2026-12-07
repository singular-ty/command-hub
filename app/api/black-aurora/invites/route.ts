export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest } from "next/server"
import { requireScopedToken } from "@/lib/security/scoped-tokens"
import { noStoreJson } from "@/lib/black-aurora/headers"
import {
  createInvite,
  listInvitesDetailed,
  revokeInvite,
} from "@/lib/black-aurora/invites"
import { getBlackAuroraMode, PUBLIC_REPO_HONESTY } from "@/lib/black-aurora/mode"

/**
 * Invite generator API — gated by HUB_APPROVER_TOKEN (scope "approve").
 * Codes are returned exactly once at creation; the store only keeps a hub-key HMAC of each code.
 */
export async function GET(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "black-aurora-invites")
  if (gate.denied) {
    gate.denied.headers.set("Cache-Control", "no-store")
    return gate.denied
  }
  return noStoreJson({
    ok: true,
    invites: listInvitesDetailed(),
    mode: getBlackAuroraMode(),
    honesty: PUBLIC_REPO_HONESTY,
    lattice_sync: false,
  })
}

/** POST — create or revoke (approver). */
export async function POST(request: NextRequest) {
  const gate = requireScopedToken(request, "approve", "black-aurora-invites")
  if (gate.denied) {
    gate.denied.headers.set("Cache-Control", "no-store")
    return gate.denied
  }

  const body = await request.json().catch(() => ({}))
  const action = String(body.action || "create")

  if (action === "revoke") {
    const r = revokeInvite(String(body.id || body.code || ""))
    return noStoreJson(r, { status: r.ok ? 200 : 404 })
  }

  if (action === "create") {
    const purpose = body.purpose === "operator" ? "operator" : "portal"
    const r = createInvite({
      label: body.label,
      instructions: body.instructions,
      expiresInHours: body.expiresInHours == null ? 168 : Number(body.expiresInHours),
      maxUses: body.maxUses == null ? 1 : Number(body.maxUses),
      code: body.code,
      purpose,
      role: body.role === "owner" ? "owner" : "operator",
    })
    if (!r.ok) return noStoreJson(r, { status: 400 })
    const path = purpose === "operator" ? `/boot?invite=${encodeURIComponent(r.token)}` : `/black-aurora/drop/${encodeURIComponent(r.token)}`
    return noStoreJson({ ...r, link: path }, { status: 201 })
  }

  return noStoreJson({ ok: false, error: "unknown_action" }, { status: 400 })
}
