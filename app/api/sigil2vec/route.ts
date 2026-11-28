export const dynamic = "force-dynamic"
export const runtime = "nodejs"

/**
 * Sigil2vec embedding index.
 * GET  ?q=text&k=5  → nearest entries (or status when no q) — open read (no secrets)
 * POST { action:"add", items:[{text,tags?}] } | { action:"clear" } — hub token required
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { NextResponse } from "next/server"
import { requireHubAuth } from "@/lib/security/api-auth"
import { addSigils, clearSigils, searchSigils, sigilStatus } from "@/lib/sigil2vec/store"

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "sigil2vec:GET" })
  if (authDenied) return authDenied
  const u = new URL(req.url)
  const q = u.searchParams.get("q")
  if (!q) return NextResponse.json({ ok: true, ...sigilStatus() })
  const k = Math.min(Number(u.searchParams.get("k")) || 5, 25)
  return NextResponse.json({ ok: true, ...(await searchSigils(q.slice(0, 2000), k)) })
}

export async function POST(req: Request) {
  const deny = requireHubAuth(req, { surface: "sigil2vec", requireInSecureMode: true })
  if (deny) return deny
  const body = await req.json().catch(() => ({}) as any)
  if (body.action === "clear") {
    clearSigils()
    return NextResponse.json({ ok: true, cleared: true })
  }
  const items = Array.isArray(body.items) ? body.items.filter((i: any) => i && typeof i.text === "string" && i.text.trim()) : []
  if (!items.length) return NextResponse.json({ ok: false, error: "items[] with text required" }, { status: 400 })
  return NextResponse.json({ ok: true, ...(await addSigils(items.slice(0, 200))) })
}
