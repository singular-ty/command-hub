export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { addinsSummary, setAddin, type AddinAction } from "@/lib/harmonic/addins"

/**
 * /api/harmonic/addins — the Harmonic Resonance brain as modular hub add-ins.
 * GET                                        list add-ins, dependencies, files, env names, local state
 * POST { action:"install"|"uninstall"|"enable"|"disable", id, cascade? }
 *      id "harmonic-resonance-brain" = one-click install of every non-experimental add-in in dependency order.
 * Built-in code only: switching an add-in is local operator state (local-data/harmonic/addins.json, mode 600).
 * Hub token required on every call. Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
const H = { hold: "HOLD_VYRNA_UNSYNC" as const, lattice_sync: false as const }
const ACTIONS: AddinAction[] = ["install", "uninstall", "enable", "disable"]

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "harmonic", requireInSecureMode: true })
  if (denied) return denied
  return NextResponse.json({ ok: true, ...H, ...addinsSummary() })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "harmonic", requireInSecureMode: true })
  if (denied) return denied
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const action = String(body?.action ?? "") as AddinAction
  const id = String(body?.id ?? "")
  if (!ACTIONS.includes(action)) return NextResponse.json({ ok: false, ...H, error: "unknown_action" }, { status: 400 })
  if (!id) return NextResponse.json({ ok: false, ...H, error: "id_required" }, { status: 400 })
  const r = setAddin(id, action, { cascade: body?.cascade === true })
  return NextResponse.json({ ...H, ...r, summary: addinsSummary() }, { status: r.ok ? 200 : r.error === "required_by_enabled_addins" ? 409 : 400 })
}
