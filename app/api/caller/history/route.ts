export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import * as C from "@/lib/caller"
import { requireHubAuth } from "@/lib/security/api-auth"

/** GET /api/caller/history[?id=] — local call log (and one transcript when id given). */
export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "caller/history:GET" })
  if (authDenied) return authDenied
  const id = new URL(req.url).searchParams.get("id")
  if (id) return NextResponse.json({ call: C.getCall(id), transcript: C.readTranscript(id) })
  return NextResponse.json({ calls: C.listCalls().slice(0, 100) })
}
