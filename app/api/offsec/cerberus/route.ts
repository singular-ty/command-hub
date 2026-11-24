/**
 * Cerberus Sentinel hub API — read/verify on-disk runs + Heimdall defensive feed. No mutations of
 * enforcement from here; containment lives behind the engagement ladder + strict AXA1 in sentinel.py.
 * Auth: requireHubAuth(requireInSecureMode). Hack-back actions are refused (18 U.S.C. § 1030).
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { type NextRequest, NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { recordIdsThreat } from "@/lib/security/ids-status"
import {
  CFAA_REFUSAL,
  exportReferral,
  ingestRun,
  listRuns,
  pushFeed,
  readFeed,
  runDetail,
  summarizeRun,
} from "@/lib/offsec/cerberus/store"

const SURFACE = "offsec:cerberus"

export async function GET(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const sp = new URL(request.url).searchParams
  const view = sp.get("view") || "status"
  const runId = sp.get("runId") || ""

  if (view === "status") {
    const runs = listRuns()
    return NextResponse.json({
      ok: true,
      capability: "offsec.cerberus",
      maturity: "BUILT+TESTED (lab netns) / DESIGNED (host-network deployment)",
      hackBack: "permanently disabled (18 U.S.C. § 1030)",
      runs,
      latest: runs[0] || null,
      feed: readFeed(Number(sp.get("limit")) || 50),
    })
  }
  if (view === "run") {
    const d = runDetail(runId)
    if (!d) return NextResponse.json({ ok: false, error: "unknown_run" }, { status: 404 })
    return NextResponse.json({ ok: true, ...d })
  }
  if (view === "referral") {
    const r = exportReferral(runId)
    if (!r.ok) return NextResponse.json(r, { status: r.error === "unknown_run" ? 404 : 409 })
    return NextResponse.json({ ok: true, runId, packet: r.packet })
  }
  if (view === "feed") {
    return NextResponse.json({ ok: true, ...readFeed(Number(sp.get("limit")) || 200) })
  }
  return NextResponse.json({ ok: false, error: "unknown_view" }, { status: 400 })
}

export async function POST(request: NextRequest) {
  const denied = requireHubAuth(request, { surface: SURFACE, requireInSecureMode: true })
  if (denied) return denied
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const action = String(body.action || "")

  if (["hack_back", "counter_attack", "strike", "scan_source", "exploit", "takedown"].includes(action)) {
    recordIdsThreat({
      severity: "high",
      source: "cerberus",
      message: `Hack-back request refused (${action})`,
      blocked: true,
      meta: { action, target: body.target },
    })
    return NextResponse.json({ ok: false, error: "hack_back_refused", reason: CFAA_REFUSAL }, { status: 403 })
  }

  if (action === "push_feed") {
    const r = pushFeed({
      severity: String(body.severity || ""),
      message: String(body.message || ""),
      rule: body.rule as string | undefined,
      attack: body.attack as string | undefined,
      source: (body.source as string | undefined) || "hub-operator",
      srcIp: body.srcIp as string | undefined,
    })
    if (!r.ok) return NextResponse.json(r, { status: 400 })
    const sev = (["info", "low"].includes(String(body.severity)) ? "info" : "medium") as "info" | "medium"
    recordIdsThreat({ severity: sev, source: "cerberus", message: String(body.message).slice(0, 160), blocked: false })
    return NextResponse.json(r)
  }

  if (action === "ingest_run") {
    const r = ingestRun(String(body.runId || ""))
    if (!r.ok) return NextResponse.json(r, { status: r.error === "unknown_run" ? 404 : 409 })
    return NextResponse.json(r)
  }

  if (action === "verify_run") {
    const s = summarizeRun(String(body.runId || ""))
    if (!s) return NextResponse.json({ ok: false, error: "unknown_run" }, { status: 404 })
    return NextResponse.json({ ok: true, summary: s })
  }

  return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 })
}
