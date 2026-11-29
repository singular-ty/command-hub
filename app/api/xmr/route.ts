export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { SWAP_NOTES, VENDORS, approvePayment, loadPayments, newReceiveAddress, rejectPayment, requestPayment, walletStatus } from "@/lib/monero-wallet"

/**
 * Hub Monero wallet (local monero-wallet-rpc only).
 * GET  — wallet state, caps, recent payments, vendor acceptance list
 * POST — { action: "receive", label } | { action: "request", address, amountXmr, vendor, memo? }
 *        | { action: "approve", id, amountXmr, addressTail } (UI only — human re-types amount + address tail)
 *        | { action: "reject", id }
 */

export async function GET(req: Request) {
  const denied = requireHubAuth(req, { surface: "xmr:GET" })
  if (denied) return denied
  return NextResponse.json({ wallet: await walletStatus(), payments: loadPayments().slice(-25).reverse(), vendors: VENDORS, swapNotes: SWAP_NOTES })
}

export async function POST(req: Request) {
  const denied = requireHubAuth(req, { surface: "xmr:POST" })
  if (denied) return denied
  let b: Record<string, unknown> = {}
  try {
    b = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON" }, { status: 400 })
  }
  const action = String(b.action || "")
  if (action === "receive") return NextResponse.json(await newReceiveAddress(String(b.label || "hub")))
  if (action === "request") {
    const r = requestPayment({ address: String(b.address || ""), amountXmr: String(b.amountXmr || ""), vendor: String(b.vendor || ""), memo: typeof b.memo === "string" ? b.memo : "" })
    return NextResponse.json(r, { status: r.ok ? 200 : 400 })
  }
  if (action === "approve") {
    const r = await approvePayment(String(b.id || ""), { amountXmr: String(b.amountXmr || ""), addressTail: String(b.addressTail || "") })
    return NextResponse.json(r, { status: r.ok ? 200 : 400 })
  }
  if (action === "reject") return NextResponse.json(rejectPayment(String(b.id || "")))
  return NextResponse.json({ ok: false, error: "action must be receive | request | approve | reject" }, { status: 400 })
}
