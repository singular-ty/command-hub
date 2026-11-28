export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { BOUNTY_PLATFORMS, createBounty, listBounties, updateBountyStatus, type BountyStatus } from "@/lib/bounty/store"
import { listEngagements } from "@/lib/offsec/engagements-store"
import { requireHubAuth } from "@/lib/security/api-auth"

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "bounty:GET" })
  if (authDenied) return authDenied
  return NextResponse.json({
    ok: true,
    submissions: listBounties(),
    workflow: ["draft", "review", "submitted"],
    platforms: BOUNTY_PLATFORMS,
    // osec5: real engagements DB (empty list = honest empty state; scope comes from /offsec/engagements)
    engagements: listEngagements().map((e) => ({
      id: e.id,
      name: e.name,
      client: e.client,
      status: e.status,
      scope: e.scope,
      findings: e.findings.length,
    })),
    hold: "HOLD_VYRNA_UNSYNC",
    lattice_sync: false,
    note: "Legal business disclosure lane only — no exploit binaries.",
  })
}

export async function POST(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "bounty:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  try {
    const body = await req.json().catch(() => ({}))
    if (body?.action === "status") {
      const id = String(body.id || "")
      const status = body.status as BountyStatus
      const r = updateBountyStatus(id, status)
      return NextResponse.json({ ...r, lattice_sync: false }, { status: r.ok ? 200 : 400 })
    }
    const r = createBounty({
      title: String(body?.title || ""),
      summary: String(body?.summary || ""),
      severity: typeof body?.severity === "string" ? body.severity : undefined,
      fromHub: typeof body?.fromHub === "string" ? body.fromHub : "local",
      intelId: typeof body?.intelId === "string" ? body.intelId : undefined,
      engagementId: typeof body?.engagementId === "string" ? body.engagementId : undefined,
      program: typeof body?.program === "string" ? body.program : undefined,
      platform: typeof body?.platform === "string" ? body.platform : undefined,
      targets: Array.isArray(body?.targets) ? body.targets.map((t: unknown) => String(t)) : undefined,
    })
    return NextResponse.json({ ...r, lattice_sync: false }, { status: r.ok ? 200 : 400 })
  } catch (err) {
    const message = err instanceof Error ? err.message : "bounty failed"
    return NextResponse.json({ ok: false, error: message.slice(0, 200), lattice_sync: false }, { status: 500 })
  }
}
