export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { gatedCreate, gatedDestroy, podsStatus, providerOf, reapExpired, type ProviderId } from "@/lib/pod-providers"

/**
 * Remote GPU pods (Runpod / Vast.ai / Akash) behind the spend gate + hard cap ledger.
 * GET  — gate, ledger, provider states (not_configured until keys are set). Also reaps expired pods.
 * POST — { action: "offers", provider, gpu? } | { action: "create", provider, offerId, usdPerHour, maxHours, gpuCount?, label? }
 *        | { action: "get"|"destroy", provider, podId } | { action: "reap" }
 * Never returns API keys.
 */

const IDS: ProviderId[] = ["runpod", "vast", "akash"]

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "pods:GET" })
  if (denied) return denied
  const reaped = await reapExpired()
  return NextResponse.json({ ...(await podsStatus()), reaped })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "pods:POST" })
  if (denied) return denied
  let b: Record<string, unknown> = {}
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON" }, { status: 400 })
  }
  const action = String(b.action || "")
  if (action === "reap") return NextResponse.json({ ok: true, reaped: await reapExpired() })
  const pid = String(b.provider || "") as ProviderId
  const p = IDS.includes(pid) ? providerOf(pid) : null
  if (!p) return NextResponse.json({ ok: false, error: "provider must be runpod | vast | akash" }, { status: 400 })
  if (action === "offers") {
    const gpu = typeof b.gpu === "string" ? b.gpu.slice(0, 40) : undefined
    return NextResponse.json(await p.offers({ gpu, limit: 20 }))
  }
  if (action === "create") {
    const r = await gatedCreate(pid, {
      offerId: String(b.offerId || "").slice(0, 120),
      usdPerHour: Number(b.usdPerHour),
      maxHours: Number(b.maxHours),
      gpuCount: b.gpuCount != null ? Number(b.gpuCount) : undefined,
      label: typeof b.label === "string" ? b.label.slice(0, 60) : undefined,
    })
    return NextResponse.json(r, { status: r.ok ? 200 : r.status === "blocked" || r.status === "not_configured" ? 409 : 502 })
  }
  const podId = String(b.podId || "").slice(0, 120)
  if (!podId) return NextResponse.json({ ok: false, error: "podId required" }, { status: 400 })
  if (action === "get") return NextResponse.json(await p.get(podId))
  if (action === "destroy") return NextResponse.json(await gatedDestroy(pid, podId))
  return NextResponse.json({ ok: false, error: "action must be offers | create | get | destroy | reap" }, { status: 400 })
}
