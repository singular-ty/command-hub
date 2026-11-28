export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { HOLD, approveRestart, healthSnapshot, isServiceId, requestRestart } from "@/lib/heimdall-health"

/**
 * Heimdall health / service control.
 * GET  — measured probes of the hub process, Ollama, SignalFrame bus, compute fabric, Ghostlight Vault
 * POST — refresh | request_restart | approve_restart
 *
 * Restarts require an explicit commanderApproved flag and requireHubAuth (used as-is).
 * Auto-kill is disabled: approved restarts are recorded, not executed as process signals.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "heimdall/health:GET" })
  if (authDenied) return authDenied
  return NextResponse.json(await healthSnapshot())
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const action = typeof body.action === "string" ? body.action : "refresh"

  const MUTATING = new Set(["request_restart", "approve_restart"])
  if (MUTATING.has(action)) {
    const denied = requireHubAuth(req, { surface: `heimdall-health:${action}`, requireInSecureMode: true })
    if (denied) return denied
  }

  if (action === "refresh" || action === "status") {
    return NextResponse.json(await healthSnapshot())
  }

  if (action === "request_restart") {
    const serviceId = typeof body.serviceId === "string" ? body.serviceId : ""
    if (!isServiceId(serviceId)) {
      return NextResponse.json({ ok: false, error: "invalid serviceId", hold: HOLD, lattice_sync: false }, { status: 400 })
    }
    const requestedBy = typeof body.requestedBy === "string" ? body.requestedBy : "operator"
    const restart = requestRestart(serviceId, requestedBy)
    return NextResponse.json({ ok: true, restart, hold: HOLD, lattice_sync: false })
  }

  if (action === "approve_restart") {
    const id = typeof body.id === "string" ? body.id : ""
    if (!id) {
      return NextResponse.json({ ok: false, error: "id required", hold: HOLD, lattice_sync: false }, { status: 400 })
    }
    const result = approveRestart(id, {
      commanderApproved: body.commanderApproved === true,
      approvedBy: typeof body.approvedBy === "string" ? body.approvedBy : "commander",
    })
    if ("ok" in result && result.ok === false) {
      return NextResponse.json({ ok: false, error: result.error, hold: HOLD, lattice_sync: false }, { status: 404 })
    }
    return NextResponse.json({ ok: true, restart: result, hold: HOLD, lattice_sync: false })
  }

  return NextResponse.json({ ok: false, error: `unknown action ${action}`, hold: HOLD, lattice_sync: false }, { status: 400 })
}
