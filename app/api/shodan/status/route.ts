import { NextResponse } from "next/server"
import { needsKey, shodanKey, upstreamError } from "@/lib/shodan/server"
import { requireHubAuth } from "@/lib/security/api-auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "shodan/status:GET" })
  if (authDenied) return authDenied
  const apiKey = shodanKey()
  if (!apiKey) return needsKey()
  try {
    const r = await fetch(`https://api.shodan.io/api-info?key=${encodeURIComponent(apiKey)}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    })
    if (!r.ok) throw new Error(`Shodan API error: ${r.status}`)
    return NextResponse.json({ ...(await r.json()), configured: true })
  } catch (e) {
    return upstreamError(e)
  }
}
