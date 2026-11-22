/**
 * SSE WhisperMesh transport (same-origin /api/signalframe/bus/stream).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransportEnvelope, TransportInbound, WhisperTransport } from "./types"

export const DEFAULT_SSE_PATH = "/api/signalframe/bus/stream"

export class SseTransport implements WhisperTransport {
  readonly id = "sse-bus-stream"
  readonly kind = "sse" as const
  private es: EventSource | null = null
  private connected = false
  private readonly path: string
  private handlers = new Set<(msg: TransportInbound) => void>()
  private channel: string = "whisper"

  constructor(path: string = DEFAULT_SSE_PATH) {
    this.path = path
  }

  isConnected(): boolean {
    return this.connected && Boolean(this.es)
  }

  start(opts?: Record<string, unknown>): void {
    if (typeof EventSource === "undefined") return
    if (this.es) return
    if (typeof opts?.channel === "string") this.channel = opts.channel
    const since = encodeURIComponent(new Date(Date.now() - 5000).toISOString())
    const url = `${this.path}?channel=${this.channel}&since=${since}`
    try {
      this.es = new EventSource(url)
      this.es.onopen = () => {
        this.connected = true
      }
      this.es.onerror = () => {
        this.connected = false
      }
      const onFrame = (e: Event) => {
        try {
          const data = JSON.parse((e as MessageEvent).data)
          const inbound: TransportInbound = { raw: data, source: "sse" }
          for (const h of this.handlers) {
            try {
              h(inbound)
            } catch {
              /* ignore */
            }
          }
        } catch {
          /* ignore bad frames */
        }
      }
      this.es.addEventListener("message", onFrame)
      this.es.addEventListener("bus", onFrame)
      this.es.addEventListener("hello", () => {
        this.connected = true
      })
    } catch {
      this.es = null
      this.connected = false
    }
  }

  stop(): void {
    try {
      this.es?.close()
    } catch {
      /* ignore */
    }
    this.es = null
    this.connected = false
  }

  /** SSE is receive-only for WhisperMesh; publish is a no-op (bus POST is elsewhere). */
  publish(_envelope: TransportEnvelope): boolean {
    return false
  }

  onInbound(handler: (msg: TransportInbound) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }
}
