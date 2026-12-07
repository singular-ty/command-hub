import { NextResponse, type NextRequest } from "next/server"
import { sessionCookieAttributes, createSessionToken, readCookie, verifySessionToken, SESSION_COOKIE, type Session } from "./session"

export function noStore(res: NextResponse): NextResponse {
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private, max-age=0")
  res.headers.set("Pragma", "no-cache")
  return res
}

export function json(body: unknown, status = 200): NextResponse {
  return noStore(NextResponse.json(body, { status }))
}

export function isHttps(req: NextRequest): boolean {
  return req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https"
}

export function withSession(res: NextResponse, req: NextRequest, op: { id: string; username: string; role: "owner" | "operator" }): NextResponse {
  const a = sessionCookieAttributes(isHttps(req))
  res.cookies.set({ ...a, value: createSessionToken(op) })
  return res
}

export function clearSession(res: NextResponse, req: NextRequest): NextResponse {
  res.cookies.set({ ...sessionCookieAttributes(isHttps(req), 0), value: "" })
  return res
}

export function sessionFrom(req: Request): Session | null {
  return verifySessionToken(readCookie(req.headers.get("cookie"), SESSION_COOKIE))
}

/** Tiny in-memory rate limiter (per process) for auth endpoints. */
const buckets = new Map<string, { n: number; reset: number }>()
export function rateLimited(key: string, max = 10, windowMs = 60_000): boolean {
  const now = Date.now()
  const b = buckets.get(key)
  if (!b || b.reset < now) {
    buckets.set(key, { n: 1, reset: now + windowMs })
    return false
  }
  b.n += 1
  return b.n > max
}

export function clientKey(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local"
}
