/**
 * iKy OSINT proxy — every method requires the hub token (fail closed, no open-lab bypass).
 * Dispatch additionally passes the staged legal ladder (stage 1 IKY_OSINT_ENABLED=1,
 * stage 2 active engagement scope listing the selector, stage 3 attestation) and is audited.
 * iKy (GPL-3.0, kennbroorg) runs as a separate local service; nothing is vendored.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { enforceLadder } from "@/lib/offsec/scope-ladder"
import { IKY_LICENSE, IKY_MODULES, IKY_UPSTREAM_COMMIT, IKY_UPSTREAM_REPO } from "@/lib/offsec/iky/catalog"
import { ikyDispatch, ikyStatus, ikyTaskResult, ikyTaskState } from "@/lib/offsec/iky/client"
import { normalizeIkyResult } from "@/lib/offsec/iky/normalize"
import { ikyInstallInfo } from "@/lib/offsec/iky/install"

const SURFACE = "offsec:iky"

function stage1Enabled(): boolean {
  return process.env.IKY_OSINT_ENABLED === "1" || process.env.IKY_OSINT_ENABLED === "true"
}

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const sp = request.nextUrl.searchParams
  const op = sp.get("op") || "status"

  if (op === "status") {
    const status = await ikyStatus()
    return NextResponse.json({
      ok: true,
      iky: status,
      stage1Enabled: stage1Enabled(),
      install: ikyInstallInfo(),
      catalog: IKY_MODULES,
      upstream: { repo: IKY_UPSTREAM_REPO, commit: IKY_UPSTREAM_COMMIT, license: IKY_LICENSE },
    })
  }
  if (op === "state") {
    const r = await ikyTaskState(String(sp.get("task") || ""), String(sp.get("module") || ""))
    return NextResponse.json(r, { status: r.status })
  }
  if (op === "result") {
    const r = await ikyTaskResult(String(sp.get("task") || ""))
    if (!r.ok) return NextResponse.json(r, { status: r.status })
    return NextResponse.json({ ok: true, view: normalizeIkyResult(r.result), result: r.result })
  }
  return NextResponse.json({ ok: false, error: "unknown_op" }, { status: 400 })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const module = String(body.module || "")
  const selector = String(body.selector || "").trim()
  if (!module || !selector) return NextResponse.json({ ok: false, error: "module and selector are required" }, { status: 400 })

  const ladder = enforceLadder({
    capability: `osint:iky:${module}`,
    scopeId: body.scopeId ? String(body.scopeId) : null,
    target: selector,
    attestation: String(body.attestation || ""),
    operator: body.operator ? String(body.operator) : undefined,
    stage1Enabled: stage1Enabled(),
  })
  if (ladder.blocked) {
    return NextResponse.json({ ok: false, error: "ladder_blocked", stage: ladder.check.stage, reason: ladder.check.reason }, { status: 403 })
  }
  const r = await ikyDispatch(module, selector)
  if (!r.ok) return NextResponse.json(r, { status: r.status })
  return NextResponse.json({ ok: true, module: r.module, task: r.task, selector: r.selector, scopeId: ladder.check.scope?.id ?? null })
}
