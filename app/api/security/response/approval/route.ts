export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { readAudit } from "@/lib/security/audit-log"
import { getShdlEngine } from "@/lib/shdl/core/shdl-engine"
import { actionHash, type ShdlAction } from "@/lib/shdl/constraint/sigma-c2"

const TYPES = ["kill_process", "delete_file", "wipe", "config_change", "suspend_process", "quarantine_artifact", "isolate_network"]

/**
 * POST /api/security/response/approval { alert_seq, action } — create an SHDL approval request
 * from a STORED, signed sensor alert (looked up by its sensor-events audit seq; the caller cannot
 * supply alert content). Decided only by the approver principal at /api/shdl/approvals; the
 * irreversible act itself still needs a Commander token at /api/security/response (tier_b).
 */
export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "security/response/approval:POST", requireInSecureMode: true })
  if (denied) return denied
  const b = (await req.json().catch(() => null)) as { alert_seq?: unknown; action?: unknown } | null
  if (!b || typeof b.alert_seq !== "number" || !Number.isInteger(b.alert_seq) || typeof b.action !== "string" || !TYPES.includes(b.action)) {
    return NextResponse.json({ ok: false, error: "alert_seq_and_action_required" }, { status: 400 })
  }
  const rec = readAudit("sensor-events", 100_000).find((r) => r.seq === b.alert_seq && r.event === "event")
  if (!rec) return NextResponse.json({ ok: false, error: "alert_not_found" }, { status: 404 })
  const d = rec.data as Record<string, any>
  const target = d.target ? JSON.stringify(d.target).slice(0, 600) : "none"
  const action: ShdlAction = {
    kind: "admin",
    lane: "defense",
    tool: `heimdall:${b.action}`,
    text: `Heimdall alert #${rec.seq} (${d.severity} ${d.category}, rule ${d.rule_id ?? "-"}, host ${d.host}): ${String(d.summary).slice(0, 300)} | target ${target} | alert_hash ${rec.hash}`,
    actor: "principal:hub",
  }
  const e = getShdlEngine()
  await e.init()
  const apr = e.sigma.approvals.request(action, actionHash(action), ["heimdall_alert", `alert_seq:${rec.seq}`, `action:${b.action}`])
  return NextResponse.json({ ok: true, approval: apr, alert: { seq: rec.seq, hash: rec.hash } })
}
