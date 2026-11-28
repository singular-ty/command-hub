export const dynamic = "force-dynamic"
export const runtime = "nodejs"

// @public-route Login exchange: POST trades the hub token for an httpOnly session (rate-limited); GET is secret-free status; DELETE logs out.
import { NextResponse } from "next/server"
import { getConfiguredHubToken } from "@/lib/security/api-auth"
import {
  busMode,
  busStatus,
  isPlainObject,
  MAX_BODY_BYTES,
  originCheck,
  readCookie,
  readJsonBody,
  rejectUnknownKeys,
  SESSION_COOKIE,
  SESSION_TTL_S,
  sessionCookieHeader,
  sfError,
  mintSessionValue,
  takeToken,
  tokenMatches,
  verifySessionValue,
} from "@/lib/signalframe/api-guard"

/**
 * Operator session for the browser UI. Exchanges the hub token (typed once by the operator)
 * for a signed HttpOnly SameSite=Strict cookie scoped to /api/signalframe, so the token is
 * never embedded in a client bundle or stored in localStorage. Status is secret-free.
 */

const SURFACE = "signalframe.session"

export async function GET(req: Request) {
  if (originCheck(req) === "cross") return sfError(403, "forbidden_origin", "Cross-origin requests are not accepted.", SURFACE)
  return NextResponse.json(
    {
      ok: true,
      bus: busStatus(),
      session: busMode() === "authenticated" ? verifySessionValue(readCookie(req, SESSION_COOKIE)) : false,
      lattice_sync: false,
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(req: Request) {
  if (busMode() !== "authenticated") {
    return sfError(409, "session_unavailable", "Operator sessions exist only when HUB_API_TOKEN is configured.", SURFACE)
  }
  if (originCheck(req) === "cross" || !req.headers.get("origin")) {
    return sfError(403, "forbidden_origin", "Session login must be a same-origin browser request.", SURFACE)
  }
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return sfError(415, "unsupported_media_type", "Content-Type must be application/json.", SURFACE)
  }
  const xf = req.headers.get("x-forwarded-for")
  const rl = takeToken(`login|${(xf ? xf.split(",")[0] : "direct").trim().slice(0, 64)}`, "session.post")
  if (!rl.ok) return sfError(429, "rate_limited", "Too many login attempts.", SURFACE, { "Retry-After": String(rl.retryAfterS) })
  const raw = await readJsonBody(req, MAX_BODY_BYTES.session, SURFACE)
  if (!raw.ok) return raw.response
  const b = raw.value
  if (!isPlainObject(b)) return sfError(400, "invalid_schema", "Body must be a JSON object.", SURFACE)
  const unknown = rejectUnknownKeys(b, ["token"])
  if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
  if (typeof b.token !== "string" || !tokenMatches(b.token, getConfiguredHubToken())) {
    return sfError(401, "unauthorized", "Operator token rejected.", SURFACE)
  }
  const value = mintSessionValue()
  const res = NextResponse.json({ ok: true, bus: busStatus(), session: true, expiresInS: SESSION_TTL_S, lattice_sync: false })
  res.headers.set("Set-Cookie", sessionCookieHeader(value, req))
  res.headers.set("Cache-Control", "no-store")
  return res
}

export async function DELETE(req: Request) {
  if (originCheck(req) === "cross") return sfError(403, "forbidden_origin", "Cross-origin requests are not accepted.", SURFACE)
  const res = NextResponse.json({ ok: true, bus: busStatus(), session: false, lattice_sync: false })
  res.headers.set("Set-Cookie", sessionCookieHeader(null, req))
  return res
}
