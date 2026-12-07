/**
 * AURORA BLACK — signed session cookie for the boot gate.
 * Cookie value = base64url(JSON{sub,u,r,iat,exp,sid}).HMAC(hub subkey "session"). httpOnly, SameSite=Strict.
 */
import crypto from "node:crypto"
import { signPayload, verifyPayload } from "./hub-key"

export const SESSION_COOKIE = "aurora_session"
export const SESSION_TTL_MS = 12 * 3600_000

export type Session = { sub: string; u: string; r: "owner" | "operator"; iat: number; exp: number; sid: string }

export function createSessionToken(op: { id: string; username: string; role: "owner" | "operator" }, ttlMs = SESSION_TTL_MS): string {
  const now = Date.now()
  return signPayload("session", {
    sub: op.id,
    u: op.username,
    r: op.role,
    iat: now,
    exp: now + ttlMs,
    sid: crypto.randomBytes(8).toString("hex"),
  })
}

export function verifySessionToken(token: string | undefined | null): Session | null {
  if (!token) return null
  const s = verifyPayload<Session>("session", token)
  if (!s || typeof s.sub !== "string" || typeof s.exp !== "number") return null
  return s
}

export function readCookie(header: string | null | undefined, name = SESSION_COOKIE): string | null {
  if (!header) return null
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=")
    if (k === name) return decodeURIComponent(v.join("="))
  }
  return null
}

export function sessionCookieAttributes(secure: boolean, maxAgeSec = SESSION_TTL_MS / 1000) {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    sameSite: "strict" as const,
    secure,
    path: "/",
    maxAge: maxAgeSec,
  }
}

/** Boot gate on unless AURORA_BOOT_GATE=0. */
export function bootGateEnabled(): boolean {
  const v = (process.env.AURORA_BOOT_GATE || "1").trim().toLowerCase()
  return !(v === "0" || v === "false" || v === "off")
}

/** Paths reachable without an operator session. */
export function isBootExempt(pathname: string): boolean {
  if (pathname === "/boot" || pathname.startsWith("/boot/")) return true
  if (pathname === "/black-aurora/admin" || pathname.startsWith("/black-aurora/admin/")) return false
  if (pathname.startsWith("/black-aurora/report/")) return false
  if (pathname === "/black-aurora" || pathname.startsWith("/black-aurora/")) return true
  if (pathname.startsWith("/api/")) return true // APIs keep their own token / scope guards
  if (pathname.startsWith("/_next/")) return true
  if (/\.(ico|png|svg|jpg|jpeg|webp|gif|css|js|map|txt|woff2?|webmanifest)$/i.test(pathname)) return true
  return false
}
