export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { busStatus, guardSignalFrame, readJsonBody, sfError, isPlainObject, rejectUnknownKeys } from "@/lib/signalframe/api-guard"
import { getConfiguredHubToken } from "@/lib/security/api-auth"
import { mintRelayTicket, probeRelayHealth, relayUrl, RELAY_PROTOCOL, TICKET_TTL_S } from "@/lib/signalframe/relay"

/**
 * SignalFrame RelayDaemon control surface — gated by lib/signalframe/api-guard.
 * GET  → measured relay status (configured? reachable? client/relay counts). No secrets.
 * POST { action:"ticket" } → single-use 60 s ticket for the WebSocket daemon. Requires a hub token
 *      (authenticated operator bus); the local-dev bus cannot mint tickets.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · loopback relay, not a mesh.
 */
const SURFACE = "signalframe.relay"

export async function GET(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: false, rate: "relay.get" })
  if (!g.ok) return g.response
  const url = relayUrl()
  const health = await probeRelayHealth(url)
  return NextResponse.json(
    {
      ok: true,
      bus: busStatus(),
      relay: { protocol: RELAY_PROTOCOL, configured: Boolean(url), url, ...health },
      lattice_sync: false,
      hold: "HOLD_VYRNA_UNSYNC",
    },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: true, rate: "relay.ticket" })
  if (!g.ok) return g.response
  const body = await readJsonBody(req, 512, SURFACE)
  if (!body.ok) return body.response
  if (!isPlainObject(body.value)) return sfError(400, "invalid_schema", "JSON object required.", SURFACE)
  const unknown = rejectUnknownKeys(body.value, ["action"])
  if (unknown) return sfError(400, "invalid_schema", unknown, SURFACE)
  if (body.value.action !== "ticket") return sfError(400, "invalid_schema", 'action must be "ticket".', SURFACE)
  const url = relayUrl()
  if (!url) return sfError(503, "relay_not_configured", "Set SIGNALFRAME_RELAY_URL and run npm run relay:daemon.", SURFACE)
  const token = getConfiguredHubToken()
  if (!token || g.principal.kind === "local-dev") {
    return sfError(403, "relay_requires_operator", "Relay tickets need an authenticated operator bus (HUB_API_TOKEN).", SURFACE)
  }
  const t = mintRelayTicket(token, g.principal.id)
  if (!t) return sfError(503, "relay_not_configured", "No hub token configured.", SURFACE)
  return NextResponse.json(
    { ok: true, url, ticket: t.ticket, expiresAt: t.expiresAt, ttlS: TICKET_TTL_S, protocol: RELAY_PROTOCOL },
    { headers: { "Cache-Control": "no-store" } },
  )
}
