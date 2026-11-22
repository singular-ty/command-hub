/**
 * BroadcastChannel WhisperMesh transport (same-origin multi-tab).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransportEnvelope, TransportInbound, WhisperTransport } from "./types"

export const DEFAULT_BC_NAME = "signalframe-whisper"

export class BroadcastChannelTransport implements WhisperTransport {
  readonly id = "broadcast-channel"
  readonly kind = "broadcast" as const
  private bc: BroadcastChannel | null = null
  private readonly name: string
  private handlers = new Set<(msg: TransportInbound) => void>()

  constructor(name: string = DEFAULT_BC_NAME) {
    this.name = name
  }

  isConnected(): boolean {
    return Boolean(this.bc)
  }

  start(): void {
    if (this.bc) return
    if (typeof BroadcastChannel === "undefined") return
    try {
      this.bc = new BroadcastChannel(this.name)
      this.bc.onmessage = (msg) => {
        const inbound: TransportInbound = { raw: msg.data, source: "broadcast" }
        for (const h of this.handlers) {
          try {
            h(inbound)
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      this.bc = null
    }
  }

  stop(): void {
    try {
      this.bc?.close()
    } catch {
      /* ignore */
    }
    this.bc = null
  }

  publish(envelope: TransportEnvelope): boolean {
    if (!this.bc) this.start()
    if (!this.bc) return false
    try {
      this.bc.postMessage({ ...envelope, source: "broadcast" })
      return true
    } catch {
      return false
    }
  }

  onInbound(handler: (msg: TransportInbound) => void): () => void {
    this.handlers.add(handler)
    return () => {
      this.handlers.delete(handler)
    }
  }
}
