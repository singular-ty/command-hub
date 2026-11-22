/**
 * Typed entry for the SignalFrame RelayDaemon core (lib/signalframe/relay/core.mjs).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
// @ts-ignore — plain ESM shared with server/relay-daemon
import * as core from "./core.mjs"

type Verify = { ok: true; principal: string; nonce: string; exp: number } | { ok: false; reason: string }
const c = core as unknown as {
  RELAY_PROTOCOL: string
  TICKET_TTL_S: number
  mintRelayTicket: (token: string | null, principalId: string, nowMs?: number) => { ticket: string; expiresAt: string } | null
  verifyRelayTicket: (token: string | null, ticket: unknown, nowMs?: number) => Verify
}
export const RELAY_PROTOCOL = c.RELAY_PROTOCOL
export const TICKET_TTL_S = c.TICKET_TTL_S
export const mintRelayTicket = c.mintRelayTicket
export const verifyRelayTicket = c.verifyRelayTicket

/** Client-facing relay URL (ws://…/relay). Not secret. Null when the operator hasn't configured one. */
export function relayUrl(): string | null {
  const u = process.env.SIGNALFRAME_RELAY_URL?.trim()
  if (!u) return null
  return /^wss?:\/\//i.test(u) ? u : null
}

/** Probe the daemon's /health over HTTP (derived from the ws URL). Measured, 1.5 s timeout. */
export async function probeRelayHealth(url = relayUrl()): Promise<
  { reachable: true; clients: number; relayed: number; rejected: number } | { reachable: false; reason: string }
> {
  if (!url) return { reachable: false, reason: "not_configured" }
  const http = url.replace(/^ws/i, "http").replace(/\/relay(\?.*)?$/, "") + "/health"
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 1500)
    const res = await fetch(http, { signal: ctl.signal, cache: "no-store" })
    clearTimeout(t)
    if (!res.ok) return { reachable: false, reason: `http_${res.status}` }
    const j = (await res.json()) as { clients?: number; relayed?: number; rejected?: number }
    return { reachable: true, clients: Number(j.clients) || 0, relayed: Number(j.relayed) || 0, rejected: Number(j.rejected) || 0 }
  } catch {
    return { reachable: false, reason: "unreachable" }
  }
}
