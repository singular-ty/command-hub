/**
 * Companion AI — request auth.
 *  "operator": hub token required (requireHubAuth, fails closed) — grants, approvals, add-ins, data actions.
 *  "chat":     hub token, OR loopback-trust so /companion "just works" on open: the request must target a loopback
 *              Host (127.0.0.1/localhost[:3100]; the container port is published on 127.0.0.1 only), carry no
 *              cross-site Origin, and Sec-Fetch-Site must be same-origin/none. Chat can only PROPOSE actions; it can
 *              never approve them or change grants. Disable with COMPANION_LOOPBACK_CHAT=0.
 */
import { NextResponse } from "next/server"
import { isHubAuthorized, requireHubAuth } from "@/lib/security/api-auth"

const DEFAULT_HOSTS = ["127.0.0.1:3100", "localhost:3100", "127.0.0.1", "localhost", "[::1]:3100"]

export function loopbackTrusted(req: Request, env: Record<string, string | undefined> = process.env): boolean {
  if (env.COMPANION_LOOPBACK_CHAT === "0") return false
  const hosts = (env.COMPANION_LOOPBACK_HOSTS?.split(",").map((x) => x.trim()).filter(Boolean)) ?? DEFAULT_HOSTS
  const host = (req.headers.get("host") || "").toLowerCase()
  if (!hosts.includes(host)) return false
  const origin = req.headers.get("origin")
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() !== host) return false
    } catch {
      return false
    }
  }
  const site = req.headers.get("sec-fetch-site")
  if (site && site !== "same-origin" && site !== "none") return false
  return true
}

export function companionAuth(req: Request, level: "chat" | "operator", surface: string): { ok: true; via: "token" | "loopback" } | { ok: false; res: NextResponse } {
  if (level === "chat") {
    if (isHubAuthorized(req)) return { ok: true, via: "token" }
    if (loopbackTrusted(req)) return { ok: true, via: "loopback" }
  }
  const denied = requireHubAuth(req, { surface, requireInSecureMode: true })
  if (denied) return { ok: false, res: denied }
  return { ok: true, via: "token" }
}
