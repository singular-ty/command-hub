export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Operator login for the AURORA BLACK boot gate. The credential is username + Argon2id password + RFC 6238 TOTP; rate-limited and locked out after repeated failures.
import { type NextRequest } from "next/server"
import { clientKey, json, rateLimited, withSession } from "@/lib/aurora/http"
import { login } from "@/lib/aurora/operators"
import { recordFailedApiAuth } from "@/lib/security/ids-status"

export async function POST(request: NextRequest) {
  if (rateLimited(`login:${clientKey(request)}`, 10)) return json({ ok: false, error: "rate_limited" }, 429)
  const body = await request.json().catch(() => ({}))
  const r = await login(String(body.username || ""), String(body.password || ""), String(body.code || ""))
  if (!r.ok) {
    recordFailedApiAuth(`aurora-login:${r.error}`)
    return json({ ok: false, error: r.error }, r.error === "locked" ? 423 : 401)
  }
  return withSession(json({ ok: true, username: r.operator.username, role: r.operator.role }), request, r.operator)
}
