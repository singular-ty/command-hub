export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import * as C from "@/lib/caller"
import { requireHubAuth } from "@/lib/security/api-auth"

/** Do-not-call list. GET list · POST { number, reason? } add · DELETE { number } remove. */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "caller/dnc:GET" })
  if (authDenied) return authDenied
  return NextResponse.json({ dnc: C.listDnc() })
}
export async function POST(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "caller/dnc:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  const { number, reason } = await req.json().catch(() => ({}) as any)
  const r = C.addDnc(String(number || ""), reason)
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
export async function DELETE(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "caller/dnc:DELETE", requireInSecureMode: true })
  if (authDenied) return authDenied
  const { number } = await req.json().catch(() => ({}) as any)
  const r = C.removeDnc(String(number || ""))
  return NextResponse.json(r, { status: r.ok ? 200 : 400 })
}
