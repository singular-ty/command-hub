/**
 * WhisperMesh transport contract — pluggable fanout backends.
 * First implementations: BroadcastChannel + SSE (same-origin LOCAL MULTI-TAB);
 * third: RelayDaemon WebSocket (opt-in, loopback daemon).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type TransportKind = "broadcast" | "sse" | "relay"

export type TransportEnvelope = {
  id: string
  channel: string
  from: string
  body: string
  createdAt: string
  tabId: string
  [key: string]: unknown
}

export type TransportInbound = {
  raw: unknown
  source: TransportKind
}

export interface WhisperTransport {
  readonly id: string
  readonly kind: TransportKind
  /** True when the underlying channel is open / connected. */
  isConnected(): boolean
  start(opts?: Record<string, unknown>): void
  stop(): void
  /** Publish outbound. Return false if transport unavailable. Never log body. */
  publish(envelope: TransportEnvelope): boolean
  /** Subscribe to inbound raw messages. Returns unsubscribe. */
  onInbound(handler: (msg: TransportInbound) => void): () => void
}
