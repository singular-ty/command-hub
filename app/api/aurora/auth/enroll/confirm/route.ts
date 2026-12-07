export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Second enrollment step: the credential is the hub-signed 10-minute enroll token plus a valid TOTP code from the newly scanned authenticator. Rate-limited.
import { type NextRequest } from "next/server"
import { clientKey, json, rateLimited, withSession } from "@/lib/aurora/http"
import { confirmEnrollment } from "@/lib/aurora/operators"
import { verifyPayload } from "@/lib/aurora/hub-key"

export async function POST(request: NextRequest) {
  if (rateLimited(`enroll-confirm:${clientKey(request)}`, 10)) return json({ ok: false, error: "rate_limited" }, 429)
  const body = await request.json().catch(() => ({}))
  const t = verifyPayload<{ op: string; exp: number }>("enroll", String(body.enrollToken || ""))
  if (!t?.op) return json({ ok: false, error: "enroll_token_invalid" }, 403)
  const r = confirmEnrollment(t.op, String(body.code || ""))
  if (!r.ok) return json(r, r.error === "bad_code" ? 401 : 400)
  return withSession(json({ ok: true, username: r.operator.username, role: r.operator.role }), request, r.operator)
}
