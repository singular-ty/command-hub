/**
 * RelayDaemon WhisperMesh transport — WebSocket client for server/relay-daemon.
 * Third TransportRegistry impl (after BroadcastChannel + SSE). Opt-in: registered only when
 * NEXT_PUBLIC_SIGNALFRAME_RELAY=1. Fetches a single-use ticket from POST /api/signalframe/relay
 * (operator session cookie / same-origin), then authenticates the socket with it.
 * Never logs bodies or tickets. HOLD_VYRNA_UNSYNC · lattice_sync: false.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { TransportEnvelope, TransportInbound, WhisperTransport } from "./types"

export const RELAY_TICKET_PATH = "/api/signalframe/relay"

type WsLike = {
  readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: ((ev: unknown) => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: ((ev: { code?: number; reason?: string }) => void) | null
  onerror: ((ev: unknown) => void) | null
}
type WsCtor = new (url: string) => WsLike
export type TicketResult = { ok: true; url: string; ticket: string } | { ok: false; reason: string }

async function defaultFetchTicket(): Promise<TicketResult> {
  try {
    const res = await fetch(RELAY_TICKET_PATH, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "ticket" }),
    })
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; ticket?: string; error?: string }
    if (!res.ok || !j.ok || !j.url || !j.ticket) return { ok: false, reason: j.error || `http_${res.status}` }
    return { ok: true, url: j.url, ticket: j.ticket }
  } catch {
    return { ok: false, reason: "unreachable" }
  }
}

export type RelayTransportState = "idle" | "ticket" | "connecting" | "authenticating" | "open" | "closed" | "unavailable"

export class RelayDaemonTransport implements WhisperTransport {
  readonly id = "relay-daemon"
  readonly kind = "relay" as const
  private ws: WsLike | null = null
  private handlers = new Set<(msg: TransportInbound) => void>()
  private _state: RelayTransportState = "idle"
  private _reason: string | null = null
  private principal: string | null = null
  private stopped = false
  private readonly fetchTicket: () => Promise<TicketResult>
  private readonly WS: WsCtor | null

  constructor(deps?: { fetchTicket?: () => Promise<TicketResult>; WebSocket?: WsCtor }) {
    this.fetchTicket = deps?.fetchTicket ?? defaultFetchTicket
    this.WS = deps?.WebSocket ?? (typeof WebSocket !== "undefined" ? (WebSocket as unknown as WsCtor) : null)
  }

  get state(): RelayTransportState {
    return this._state
  }
  get reason(): string | null {
    return this._reason
  }
  get relayPrincipal(): string | null {
    return this.principal
  }

  isConnected(): boolean {
    return this._state === "open"
  }

  start(): void {
    if (this.ws || this._state === "ticket") return
    this.stopped = false
    void this.connect()
  }

  /** Resolves once the socket is authenticated or has failed (for tests / status). */
  async connect(): Promise<RelayTransportState> {
    if (!this.WS) {
      this._state = "unavailable"
      this._reason = "websocket_unavailable"
      return this._state
    }
    this._state = "ticket"
    const t = await this.fetchTicket()
    if (this.stopped) return this._state
    if (!t.ok) {
      this._state = "unavailable"
      this._reason = t.reason
      return this._state
    }
    return new Promise((resolve) => {
      let settled = false
      const settle = (s: RelayTransportState) => {
        if (!settled) {
          settled = true
          resolve(s)
        }
      }
      this._state = "connecting"
      let ws: WsLike
      try {
        ws = new this.WS!(t.url)
      } catch {
        this._state = "unavailable"
        this._reason = "connect_failed"
        return settle(this._state)
      }
      this.ws = ws
      ws.onopen = () => {
        this._state = "authenticating"
        ws.send(JSON.stringify({ type: "auth", ticket: t.ticket }))
      }
      ws.onmessage = (ev) => {
        let msg: { type?: string; principal?: string; envelope?: unknown; code?: string }
        try {
          msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data))
        } catch {
          return
        }
        if (msg.type === "hello") {
          this._state = "open"
          this._reason = null
          this.principal = typeof msg.principal === "string" ? msg.principal : null
          return settle(this._state)
        }
        if (msg.type === "event" && msg.envelope) {
          const inbound: TransportInbound = { raw: msg.envelope, source: "relay" }
          for (const h of this.handlers) {
            try {
              h(inbound)
            } catch {
              /* ignore */
            }
          }
        }
      }
      ws.onclose = (ev) => {
        this.ws = null
        this._state = "closed"
        this._reason = ev?.reason || (ev?.code ? `close_${ev.code}` : "closed")
        settle(this._state)
      }
      ws.onerror = () => {
        this._reason = "socket_error"
      }
    })
  }

  stop(): void {
    this.stopped = true
    try {
      this.ws?.close(1000, "stop")
    } catch {
      /* ignore */
    }
    this.ws = null
    this._state = "closed"
  }

  publish(envelope: TransportEnvelope): boolean {
    if (!this.ws || this._state !== "open") return false
    try {
      this.ws.send(JSON.stringify({ type: "publish", envelope }))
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
