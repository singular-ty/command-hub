/**
 * TransportRegistry — fan-in/fan-out for WhisperMesh transports.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransportEnvelope, TransportInbound, TransportKind, WhisperTransport } from "./types"
import { BroadcastChannelTransport } from "./broadcast-channel"
import { SseTransport } from "./sse"
import { RelayDaemonTransport } from "./relay-daemon"

export type RegistryStatus = {
  /** BC/SSE label, unchanged from the pre-abstraction bridge. Relay is reported separately. */
  transport: "broadcast" | "sse" | "both" | "none"
  connected: Record<string, boolean>
  kinds: TransportKind[]
  relay: boolean
}

export class TransportRegistry {
  private transports = new Map<string, WhisperTransport>()
  private unsubs: Array<() => void> = []
  private inboundHandlers = new Set<(msg: TransportInbound) => void>()
  private started = false

  register(t: WhisperTransport): void {
    this.transports.set(t.id, t)
  }

  list(): WhisperTransport[] {
    return [...this.transports.values()]
  }

  get(id: string): WhisperTransport | undefined {
    return this.transports.get(id)
  }

  onInbound(handler: (msg: TransportInbound) => void): () => void {
    this.inboundHandlers.add(handler)
    return () => {
      this.inboundHandlers.delete(handler)
    }
  }

  private fanIn(msg: TransportInbound): void {
    for (const h of this.inboundHandlers) {
      try {
        h(msg)
      } catch {
        /* ignore */
      }
    }
  }

  startAll(opts?: Record<string, unknown>): void {
    if (this.started) {
      for (const t of this.transports.values()) t.start(opts)
      return
    }
    this.started = true
    for (const t of this.transports.values()) {
      const unsub = t.onInbound((msg) => this.fanIn(msg))
      this.unsubs.push(unsub)
      t.start(opts)
    }
  }

  stopAll(): void {
    for (const u of this.unsubs) {
      try {
        u()
      } catch {
        /* ignore */
      }
    }
    this.unsubs = []
    for (const t of this.transports.values()) t.stop()
    this.started = false
  }

  /** Publish to every transport that accepts publish (typically BroadcastChannel). */
  publish(envelope: TransportEnvelope): { ok: boolean; via: string[] } {
    const via: string[] = []
    for (const t of this.transports.values()) {
      if (t.publish(envelope)) via.push(t.id)
    }
    return { ok: via.length > 0, via }
  }

  status(): RegistryStatus {
    const connected: Record<string, boolean> = {}
    let bc = false
    let sse = false
    let relay = false
    const kinds: TransportKind[] = []
    for (const t of this.transports.values()) {
      const c = t.isConnected()
      connected[t.id] = c
      kinds.push(t.kind)
      if (t.kind === "broadcast" && c) bc = true
      if (t.kind === "sse" && c) sse = true
      if (t.kind === "relay" && c) relay = true
    }
    const transport = bc && sse ? "both" : bc ? "broadcast" : sse ? "sse" : "none"
    return { transport, connected, kinds, relay }
  }

  /** Test helper — stop and clear registrations. */
  __resetForTests(): void {
    this.stopAll()
    this.transports.clear()
    this.inboundHandlers.clear()
  }
}

/** Default registry: BroadcastChannel + SSE as the first TransportRegistry impls. */
export function createDefaultWhisperRegistry(deps?: {
  bcName?: string
  ssePath?: string
  /** Register the RelayDaemon transport. Default: NEXT_PUBLIC_SIGNALFRAME_RELAY === "1". */
  relay?: boolean
}): TransportRegistry {
  const reg = new TransportRegistry()
  reg.register(new BroadcastChannelTransport(deps?.bcName))
  reg.register(new SseTransport(deps?.ssePath))
  const relayOn = deps?.relay ?? process.env.NEXT_PUBLIC_SIGNALFRAME_RELAY === "1"
  if (relayOn) reg.register(new RelayDaemonTransport())
  return reg
}
