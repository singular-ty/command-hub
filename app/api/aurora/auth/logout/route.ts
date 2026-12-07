export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Clears the caller's own boot-gate session cookie. Does nothing else.
import { type NextRequest } from "next/server"
import { clearSession, json } from "@/lib/aurora/http"

export async function POST(request: NextRequest) {
  return clearSession(json({ ok: true }), request)
}
