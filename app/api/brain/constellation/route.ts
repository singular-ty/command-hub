export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { verifyCommanderToken } from "@/lib/security/commander-token"
import { BANDS, FrequencyPulseScheduler, getConstellationService, normalizeScope, scopeChecksum, specChecksum, topoOrder } from "@/lib/constellation"

/**
 * /api/brain/constellation — task/AI-deployment graphs with anti-drift + return-to-self.
 * GET  → recent reports, anti-drift audit, frequency bands (labels → SWRR weights), running ids
 * POST { action: "deploy", spec }            run a constellation, return the full report
 *      { action: "validate", spec }          ids / deps / cycle / executors + topo order + checksums
 *      { action: "approve", spec, commanderToken }  REPLAY_APPROVED_ONLY: approve a spec checksum
 *      { action: "check", output, scope?, mustInclude?, mustNotInclude?, baselineKey? }
 *      { action: "baseline", baselineKey, output }   accept a known-good output
 *      { action: "scope", id, scope }        set the live scope of a running constellation (change → ABORT)
 *      { action: "report", id }              read one stored report
 *      { action: "return_to_self" }          rebaseline drifted lanes now
 * Frequencies are naming labels for priority bands — never authentication. HOLD_VYRNA_UNSYNC.
 */
const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "brain", requireInSecureMode: true })
  if (denied) return denied
  const svc = getConstellationService()
  return NextResponse.json({
    ok: true,
    ...H,
    reports: svc.maker.listReports(20),
    running: [...svc.maker.running.entries()].map(([id, r]) => ({ id, ...r })),
    audit: svc.antiDrift.recent(60),
    baselines: svc.antiDrift.baselineKeys(),
    bands: BANDS.map((b) => ({ ...b, note: "label → scheduler weight; not auth, not measured" })),
    swrrWindow: FrequencyPulseScheduler.saturatedOrder(18),
    replayApprovedOnly: process.env.REPLAY_APPROVED_ONLY === "true" || process.env.REPLAY_APPROVED_ONLY === "1",
  })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "brain", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, any> | null
  if (!body || typeof body !== "object") return NextResponse.json({ ok: false, ...H, error: "json_body_required" }, { status: 400 })
  if (JSON.stringify(body).length > 200_000) return NextResponse.json({ ok: false, ...H, error: "body_too_large" }, { status: 413 })
  const svc = getConstellationService()
  const action = String(body.action ?? "deploy").toLowerCase()
  try {
    switch (action) {
      case "deploy": {
        if (!body.spec) return NextResponse.json({ ok: false, ...H, error: "spec_required" }, { status: 400 })
        const rep = await svc.maker.run(body.spec)
        const code = rep.status === "INVALID" ? 400 : rep.status === "BLOCKED" ? 403 : 200
        return NextResponse.json({ ok: rep.status === "COMPLETE", ...H, report: rep }, { status: code })
      }
      case "validate": {
        if (!body.spec) return NextResponse.json({ ok: false, ...H, error: "spec_required" }, { status: 400 })
        const errors = svc.maker.validate(body.spec)
        return NextResponse.json({
          ok: !errors.length, ...H, errors,
          order: errors.length ? null : topoOrder(body.spec.nodes),
          specChecksum: specChecksum(body.spec), scopeChecksum: scopeChecksum({ goal: body.spec.goal ?? "", ...(body.spec.scope ?? {}) }),
        })
      }
      case "approve": {
        if (!body.spec) return NextResponse.json({ ok: false, ...H, error: "spec_required" }, { status: 400 })
        const chk = specChecksum(body.spec)
        const v = verifyCommanderToken(body.commanderToken, { action: "constellation_approve", target: chk })
        svc.antiDrift.audit(null, null, { check: "governor_approve", action: v.ok ? "NONE" : "BLOCK", detail: v.ok ? `approved ${chk.slice(0, 12)}` : `denied: ${v.error}` })
        if (!v.ok) return NextResponse.json({ ok: false, ...H, error: v.error, specChecksum: chk }, { status: 403 })
        svc.antiDrift.approved.add(chk)
        return NextResponse.json({ ok: true, ...H, specChecksum: chk })
      }
      case "check": {
        if (typeof body.output !== "string") return NextResponse.json({ ok: false, ...H, error: "output_required" }, { status: 400 })
        const v = svc.antiDrift.checkOutput(normalizeScope(body.scope), body.output, {
          mustInclude: body.mustInclude, mustNotInclude: body.mustNotInclude, baselineKey: body.baselineKey ?? null,
        })
        for (const f of v.findings) svc.antiDrift.audit(null, null, f)
        return NextResponse.json({ ok: true, ...H, verdict: v })
      }
      case "baseline": {
        if (typeof body.baselineKey !== "string" || typeof body.output !== "string")
          return NextResponse.json({ ok: false, ...H, error: "baselineKey_and_output_required" }, { status: 400 })
        svc.antiDrift.acceptBaseline(body.baselineKey, body.output)
        return NextResponse.json({ ok: true, ...H, baselineKey: body.baselineKey })
      }
      case "scope": {
        if (typeof body.id !== "string" || !body.scope) return NextResponse.json({ ok: false, ...H, error: "id_and_scope_required" }, { status: 400 })
        svc.liveScopes.set(body.id, body.scope)
        return NextResponse.json({ ok: true, ...H, id: body.id, scopeChecksum: scopeChecksum(body.scope) })
      }
      case "report": {
        const r = typeof body.id === "string" ? svc.maker.readReport(body.id) : null
        return r ? NextResponse.json({ ok: true, ...H, report: r }) : NextResponse.json({ ok: false, ...H, error: "not_found" }, { status: 404 })
      }
      case "return_to_self":
        return NextResponse.json({ ...H, ...svc.returnToSelf() })
      default:
        return NextResponse.json({ ok: false, ...H, error: "unknown_action" }, { status: 400 })
    }
  } catch (e) {
    return NextResponse.json({ ok: false, ...H, error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
