/**
 * SignalFrame team-bus SSE stream — ADD-ONLY multi-tab reconnect path.
 * Polls existing team-bus store; streams text/event-stream.
 * Privacy Fortress: never console.log message bodies.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false · LOCAL MULTI-TAB (not live mesh)
 */
export const dynamic = "force-dynamic"
export const runtime = "nodejs"
export const preferredRegion = "auto"

import { listTeamMessagesSince, teamBusStatus } from "@/lib/signalframe/team-bus"
import {
  acquireStream,
  busStatus,
  guardSignalFrame,
  parseReadChannel,
  releaseStream,
  sfError,
} from "@/lib/signalframe/api-guard"

const SURFACE = "signalframe.bus.stream"

const POLL_MS = 1200
const HEARTBEAT_MS = 15000
const MAX_MS = 5 * 60 * 1000 // 5 min then client reconnects

function encodeSse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

export async function GET(req: Request) {
  // Same access boundary as GET /api/signalframe/messages (shared guard).
  const g = guardSignalFrame(req, { surface: SURFACE, mutating: false, rate: "stream.get" })
  if (!g.ok) return g.response
  const url = new URL(req.url)
  const channel = parseReadChannel(url.searchParams.get("channel"), "whisper")
  if (channel === null) return sfError(400, "unsupported_channel", "channel must be team | whisper | system | all.", SURFACE)
  const sinceParam = url.searchParams.get("since")
  if (sinceParam !== null && (sinceParam.length > 40 || Number.isNaN(Date.parse(sinceParam)))) {
    return sfError(400, "invalid_schema", "since must be an ISO-8601 timestamp.", SURFACE)
  }
  let cursor = sinceParam ? new Date(sinceParam).toISOString() : new Date(Date.now() - 10_000).toISOString()
  if (!acquireStream(g.rateKey)) {
    return sfError(429, "too_many_streams", "Too many concurrent bus streams for this principal.", SURFACE, { "Retry-After": "5" })
  }
  const streamKey = g.rateKey
  let released = false
  const releaseOnce = () => {
    if (released) return
    released = true
    releaseStream(streamKey)
  }
  const seen = new Set<string>()

  const stream = new ReadableStream({
    cancel() {
      releaseOnce()
    },
    start(controller) {
      const encoder = new TextEncoder()
      let closed = false
      const startedAt = Date.now()

      const push = (chunk: string) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(chunk))
        } catch {
          closed = true
          releaseOnce()
        }
      }

      // Hello — metadata only
      push(
        encodeSse("hello", {
          ok: true,
          transport: "sse",
          badge: "LOCAL MULTI-TAB",
          hold: "HOLD_VYRNA_UNSYNC",
          lattice_sync: false,
          channel,
          bus: busStatus(),
          principal: { id: g.principal.id, kind: g.principal.kind },
          note: "Same-origin multi-tab reconnect. Not live mesh / Vyrna lattice.",
          store: {
            count: teamBusStatus().count,
            encryptionAvailable: teamBusStatus().encryptionAvailable,
          },
        }),
      )

      const tick = () => {
        if (closed) {
          stopTimers()
          return
        }
        if (Date.now() - startedAt > MAX_MS) {
          push(
            encodeSse("bye", {
              ok: true,
              reason: "max_duration",
              lattice_sync: false,
              hold: "HOLD_VYRNA_UNSYNC",
              reconnect: true,
            }),
          )
          cleanup()
          try {
            controller.close()
          } catch {
            /* ignore */
          }
          return
        }

        try {
          const msgs = listTeamMessagesSince({ channel, since: cursor, limit: 40 })
          for (const m of msgs) {
            if (seen.has(m.id)) continue
            seen.add(m.id)
            // Advance cursor past this message
            if (m.createdAt > cursor) cursor = m.createdAt
            // Stream full message to authorized local client — never log body
            push(
              encodeSse("bus", {
                id: m.id,
                channel: m.channel,
                from: m.from,
                displayName: m.displayName,
                body: m.body,
                createdAt: m.createdAt,
                lattice_sync: false as const,
                hold: "HOLD_VYRNA_UNSYNC" as const,
                source: "sse",
                bodyLen: typeof m.body === "string" ? m.body.length : 0,
              }),
            )
          }
        } catch {
          // Do not log details that might include bodies
          push(
            encodeSse("error", {
              ok: false,
              error: "poll_failed",
              lattice_sync: false,
              hold: "HOLD_VYRNA_UNSYNC",
            }),
          )
        }
      }

      const pollTimer = setInterval(tick, POLL_MS)
      const hbTimer = setInterval(() => {
        push(
          encodeSse("heartbeat", {
            ok: true,
            at: new Date().toISOString(),
            cursor,
            lattice_sync: false,
            hold: "HOLD_VYRNA_UNSYNC",
            badge: "LOCAL MULTI-TAB",
          }),
        )
      }, HEARTBEAT_MS)

      // Initial poll
      tick()

      function stopTimers() {
        clearInterval(pollTimer)
        clearInterval(hbTimer)
        releaseOnce()
      }
      const cleanup = () => {
        closed = true
        stopTimers()
      }

      req.signal.addEventListener("abort", () => {
        cleanup()
        try {
          controller.close()
        } catch {
          /* ignore */
        }
      })
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "X-Whisper-Bridge": "LOCAL-MULTI-TAB",
      "X-Lattice-Sync": "false",
    },
  })
}
