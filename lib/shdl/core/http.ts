/**
 * Shared helpers for /api/shdl/* routes: hub auth (always required), JSON body parsing, and the
 * lattice_sync:false / HOLD invariant on every response (T15).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"

export const SHDL_INVARIANT = { hold: "HOLD_VYRNA_UNSYNC", lattice_sync: false } as const

export function shdlJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json({ ...body, ...SHDL_INVARIANT }, { status })
}

export function shdlAuth(req: Request) {
  return requireHubAuth(req, { surface: "shdl", requireInSecureMode: true })
}

export async function shdlBody(req: Request): Promise<Record<string, unknown> | null> {
  const b = await req.json().catch(() => null)
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : null
}

export function shdlError(e: unknown) {
  return shdlJson({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
}
