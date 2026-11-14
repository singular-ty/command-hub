export const dynamic = "force-dynamic"
export const runtime = "nodejs"

import { NextResponse } from "next/server"
import { listTeamMessages, postTeamMessage, teamBusStatus } from "@/lib/signalframe/team-bus"
import {
  busStatus,
  canWriteChannel,
  guardSignalFrame,
  MAX_BODY_BYTES,
  parseLimit,
  parsePostMessage,
  parseReadChannel,
  readJsonBody,
  sfError,
} from "@/lib/signalframe/api-guard"

/**
 * SignalFrame team messaging API — gated by lib/signalframe/api-guard (single shared layer).
 * Identity (`from`) is the server-assigned principal; `displayName` is cosmetic.
 * Privacy Fortress: never logs message bodies.
 */

const SURFACE = "signalframe.messages"

export async function GET(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: false, rate: "messages.get" })
  if (!g.ok) return g.response
  const url = new URL(req.url)
  const channel = parseReadChannel(url.searchParams.get("channel"), "all")
  if (channel === null) return sfError(400, "unsupported_channel", "channel must be team | whisper | system | all.", SURFACE)
  const limit = parseLimit(url.searchParams.get("limit"), 50, 200)
  if (limit === null) return sfError(400, "invalid_schema", "limit must be an integer 1–200.", SURFACE)
  const messages = listTeamMessages({ channel, limit })
  return NextResponse.json(
    { ...teamBusStatus(), ok: true, bus: busStatus(), principal: { id: g.principal.id, kind: g.principal.kind }, messages },
    { headers: { "Cache-Control": "no-store" } },
  )
}

export async function POST(req: Request) {
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: true, rate: "messages.post" })
  if (!g.ok) return g.response
  const raw = await readJsonBody(req, MAX_BODY_BYTES.messages, SURFACE)
  if (!raw.ok) return raw.response
  const parsed = parsePostMessage(raw.value, g.principal)
  if (!parsed.ok) {
    return "channel" in parsed
      ? sfError(400, "unsupported_channel", parsed.detail, SURFACE)
      : sfError(400, "invalid_schema", parsed.detail, SURFACE)
  }
  const { channel, body, displayName } = parsed.value
  if (!canWriteChannel(g.principal, channel)) {
    return sfError(403, "forbidden_channel", `Principal may not write to '${channel}'.`, SURFACE)
  }
  try {
    const result = postTeamMessage({ channel, body, from: g.principal.id, displayName })
    if (!result.ok) return sfError(400, "invalid_schema", result.error, SURFACE)
    return NextResponse.json(
      {
        ok: true,
        id: result.id,
        channel: result.channel,
        from: g.principal.id,
        displayName,
        encrypted: result.encrypted,
        bodyHash: result.bodyHash,
        bus: busStatus(),
        hold: "HOLD_VYRNA_UNSYNC",
        lattice_sync: false,
      },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch {
    // Never echo internal error text (may contain paths); never log the body.
    return NextResponse.json({ ok: false, error: "post_failed", detail: "Bus write failed.", surface: SURFACE, lattice_sync: false }, { status: 500 })
  }
}
