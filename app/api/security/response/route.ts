export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { requireScopedToken } from "@/lib/security/scoped-tokens"
import { changeAllowlist, loadAllowlist, allowlistPin } from "@/lib/heimdall/response/allowlist"
import { disableEngagement, enableEngagement } from "@/lib/heimdall/response/engagement"
import { holdIsolation, laneSnapshot, resetFpBudget, reverseAction, tickLeases, tierB, type TierBType } from "@/lib/heimdall/response/lane"
import { loadPolicy } from "@/lib/heimdall/response/policy"
import { appendAudit } from "@/lib/security/audit-log"

/**
 * Heimdall sensor-response lane control.
 * GET  — status (hub token): active actions, FP budget, engagement, allowlist pin, flags. Runs lease tick.
 * POST { op } —
 *   reverse {action_id} | hold {action_id}            → approver principal (HUB_APPROVER_TOKEN)
 *   tier_b {type, target, ref?, commanderToken}        → hub token + Commander token
 *   allowlist_add|allowlist_update {entry, commanderToken} | allowlist_remove {id, commanderToken}
 *   engagement_enable {attestation, commanderToken} | engagement_disable {commanderToken}
 *   reset_fp_budget {commanderToken} | tick
 */
export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "security/response:GET" })
  if (denied) return denied
  await tickLeases()
  const al = loadAllowlist()
  return NextResponse.json({ ok: true, ...laneSnapshot(), allowlist: { pin: allowlistPin(), rev: al.list.rev, entries: al.list.entries, invalidated: al.list.invalidated, alerts: al.alerts } })
}

const json = (b: Record<string, unknown>, status = 200) => NextResponse.json(b, { status })

export async function POST(req: Request) {
  let body: Record<string, any>
  try {
    body = (await req.clone().json()) as Record<string, any>
  } catch {
    return json({ ok: false, error: "bad_json" }, 400)
  }
  const op = String(body?.op ?? "")
  if (op === "reverse" || op === "hold") {
    const auth = requireScopedToken(req, "approve", `security/response:${op}`)
    if (auth.denied) return auth.denied
    const by = `principal:${auth.principal.id}`
    if (typeof body.action_id !== "string") return json({ ok: false, error: "action_id_required" }, 400)
    const r = op === "reverse" ? await reverseAction(body.action_id, by) : holdIsolation(body.action_id, by)
    return json(r, r.status)
  }
  const denied = requireHubAuth(req, { surface: `security/response:${op || "POST"}`, requireInSecureMode: true })
  if (denied) return denied
  const token = typeof body.commanderToken === "string" ? body.commanderToken : null
  let r: { ok: boolean; status?: number; [k: string]: unknown }
  switch (op) {
    case "tick":
      r = await tickLeases()
      break
    case "tier_b":
      r = await tierB(body.type as TierBType, body.target ?? {}, token, typeof body.ref === "string" ? body.ref : null, "principal:hub")
      break
    case "allowlist_add":
    case "allowlist_update":
      r = changeAllowlist(op === "allowlist_add" ? "add" : "update", body.entry, token)
      break
    case "allowlist_remove":
      r = changeAllowlist("remove", { id: body.id }, token)
      break
    case "engagement_enable":
      r = enableEngagement(body.attestation, token, loadPolicy().engagement)
      break
    case "engagement_disable":
      r = disableEngagement(token)
      break
    case "reset_fp_budget":
      r = resetFpBudget(token, "principal:hub")
      break
    default:
      return json({ ok: false, error: "unknown_op" }, 400)
  }
  if (op.startsWith("allowlist_") || op.startsWith("engagement_")) appendAudit("sensor-response", op, { ok: r.ok, error: r.error ?? null, id: body.entry?.id ?? body.id ?? body.attestation?.engagement_id ?? null })
  const { status, ...rest } = r
  return json(rest, typeof status === "number" ? status : r.ok ? 200 : 400)
}
