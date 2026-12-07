export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route First-run operator enrollment. The credential is a hub-signed, hashed, expiring, single-use operator invite; it is consumed before any account is created. Rate-limited.
import { type NextRequest } from "next/server"
import QRCode from "qrcode"
import { clientKey, json, rateLimited } from "@/lib/aurora/http"
import { peekInvite, verifyInvite } from "@/lib/black-aurora/invites"
import { beginEnrollment, normalizeUsername, validUsername } from "@/lib/aurora/operators"
import { checkPasswordPolicy } from "@/lib/aurora/password"
import { signPayload } from "@/lib/aurora/hub-key"

export async function POST(request: NextRequest) {
  if (rateLimited(`enroll:${clientKey(request)}`, 8)) return json({ ok: false, error: "rate_limited" }, 429)
  const body = await request.json().catch(() => ({}))
  const invite = String(body.invite || "")
  const username = normalizeUsername(String(body.username || ""))
  const password = String(body.password || "")

  // Validate inputs BEFORE consuming the invite so a typo does not burn it.
  if (!validUsername(username)) return json({ ok: false, error: "invalid_username", problems: ["3–32 chars: a-z 0-9 . _ -"] }, 400)
  const policy = checkPasswordPolicy(password, username)
  if (!policy.ok) return json({ ok: false, error: "weak_password", problems: policy.problems }, 400)
  const peek = peekInvite(invite)
  if (!peek || peek.purpose !== "operator" || peek.status !== "active") {
    return json({ ok: false, error: "invite_invalid", reason: peek ? (peek.purpose !== "operator" ? "wrong_purpose" : peek.status) : "not_found" }, 403)
  }

  const v = verifyInvite(invite, { purpose: "operator", redeemedBy: username })
  if (!v.ok) return json({ ok: false, error: "invite_invalid", reason: v.reason }, 403)

  const r = await beginEnrollment({ username, password, role: peek.role === "owner" ? "owner" : "operator", inviteId: peek.id })
  if (!r.ok) return json(r, 400)

  const qr = await QRCode.toDataURL(r.otpauth, { margin: 1, width: 240, color: { dark: "#000000", light: "#ffffff" } })
  // Short-lived signed handle for the confirm step (10 min).
  const enrollToken = signPayload("enroll", { op: r.operator.id, exp: Date.now() + 10 * 60_000 })
  return json({ ok: true, username: r.operator.username, role: r.operator.role, otpauth: r.otpauth, secret: r.secret, qr, enrollToken })
}
