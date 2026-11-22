/**
 * WhisperMesh multi-tab bus bridge (client).
 * Behavioral facade over TransportRegistry — BroadcastChannel + SSE are the first
 * registered transports (LOCAL MULTI-TAB). Not live mesh.
 * HOLD_VYRNA_UNSYNC · lattice_sync: false
 * Privacy Fortress: never console.log message bodies — meta / ids / lengths only.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { createDefaultWhisperRegistry, type TransportRegistry } from "@/lib/signalframe/transports/registry"
import { DEFAULT_BC_NAME } from "@/lib/signalframe/transports/broadcast-channel"
import { DEFAULT_SSE_PATH } from "@/lib/signalframe/transports/sse"
import type { TransportEnvelope } from "@/lib/signalframe/transports/types"

export const WHISPER_BC_NAME = DEFAULT_BC_NAME
export const WHISPER_SSE_PATH = DEFAULT_SSE_PATH

export type WhisperBridgeChannel = "whisper" | "team" | "system"

export type WhisperBridgeEvent = {
  type: "whisper" | "team" | "system" | "bridge-hello"
  id: string
  channel: WhisperBridgeChannel
  from: string
  body: string
  createdAt: string
  lattice_sync: false
  hold: "HOLD_VYRNA_UNSYNC"
  source: "broadcast" | "sse" | "relay" | "local"
  tabId: string
  bodyLen?: number
}

export type WhisperBridgeStatus = {
  channelConnected: boolean
  sseConnected: boolean
  lastEventAt: string | null
  lastEventId: string | null
  eventCount: number
  tabId: string
  transport: "broadcast" | "sse" | "both" | "none"
  lattice_sync: false
  hold: "HOLD_VYRNA_UNSYNC"
  badge: "LOCAL MULTI-TAB"
  note: string
  /** RelayDaemon transport connected (opt-in; false when not registered). */
  relayConnected?: boolean
}

type Listener = (ev: WhisperBridgeEvent) => void

const TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : `tab-${Date.now().toString(36)}`

let registry: TransportRegistry | null = null
let started = false
let lastEventAt: string | null = null
let lastEventId: string | null = null
let eventCount = 0
const seenIds = new Set<string>()
const listeners = new Set<Listener>()
let inboundUnsub: (() => void) | null = null

function metaLog(msg: string): void {
  console.log(`⟐ whisper-bridge · ${msg} · lattice_sync: false`)
}

function ensureRegistry(): TransportRegistry {
  if (!registry) {
    registry = createDefaultWhisperRegistry({ bcName: WHISPER_BC_NAME, ssePath: WHISPER_SSE_PATH })
  }
  return registry
}

function transportLabel(): WhisperBridgeStatus["transport"] {
  return ensureRegistry().status().transport
}

export function getWhisperBridgeStatus(): WhisperBridgeStatus {
  const st = ensureRegistry().status()
  const bcOk = Object.entries(st.connected).some(([id, c]) => c && id.includes("broadcast"))
  const sseOk = Object.entries(st.connected).some(([id, c]) => c && id.includes("sse"))
  return {
    channelConnected: bcOk,
    sseConnected: sseOk,
    lastEventAt,
    lastEventId,
    eventCount,
    tabId: TAB_ID,
    transport: st.transport,
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    badge: "LOCAL MULTI-TAB",
    note: "Same-origin multi-tab fanout only. Not live Vyrna / mesh lattice sync.",
    relayConnected: st.relay,
  }
}

function remember(id: string): boolean {
  if (!id) return false
  if (seenIds.has(id)) return false
  seenIds.add(id)
  if (seenIds.size > 400) {
    const first = seenIds.values().next().value
    if (first) seenIds.delete(first)
  }
  return true
}

function emit(ev: WhisperBridgeEvent, fromRemote: boolean): void {
  if (!remember(ev.id) && fromRemote) return
  lastEventAt = new Date().toISOString()
  lastEventId = ev.id
  eventCount += 1
  for (const fn of listeners) {
    try {
      fn(ev)
    } catch {
      /* ignore listener errors */
    }
  }
}

function normalizeIncoming(raw: unknown, source: "broadcast" | "sse" | "relay"): WhisperBridgeEvent | null {
  if (!raw || typeof raw !== "object") return null
  const r = raw as Record<string, unknown>
  const body = typeof r.body === "string" ? r.body : ""
  const channel =
    r.channel === "team" || r.channel === "system" || r.channel === "whisper"
      ? (r.channel as WhisperBridgeChannel)
      : "whisper"
  const id =
    typeof r.id === "string" && r.id
      ? r.id
      : `ev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const from = typeof r.from === "string" ? r.from.slice(0, 64) : "peer"
  const tabId = typeof r.tabId === "string" ? r.tabId : "unknown"
  // Ignore our own BroadcastChannel echoes
  if ((source === "broadcast" || source === "relay") && tabId === TAB_ID) return null
  return {
    type: channel === "system" ? "system" : channel === "team" ? "team" : "whisper",
    id,
    channel,
    from,
    body,
    createdAt: typeof r.createdAt === "string" ? r.createdAt : new Date().toISOString(),
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    source,
    tabId,
    bodyLen: body.length,
  }
}

/** Publish a whisper/team/system event to other same-origin tabs (BroadcastChannel). */
export function publishWhisperBridgeEvent(input: {
  id?: string
  channel?: WhisperBridgeChannel
  from?: string
  body: string
  createdAt?: string
}): WhisperBridgeEvent | null {
  if (typeof window === "undefined") return null
  const reg = ensureRegistry()
  // Ensure broadcast is up even if startWhisperBridge has not been called yet (pre-refactor behavior).
  reg.get("broadcast-channel")?.start()
  const body = typeof input.body === "string" ? input.body : ""
  const channel = input.channel || "whisper"
  const ev: WhisperBridgeEvent = {
    type: channel === "system" ? "system" : channel === "team" ? "team" : "whisper",
    id: input.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    channel,
    from: (input.from || "operator").slice(0, 64),
    body,
    createdAt: input.createdAt || new Date().toISOString(),
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    source: "local",
    tabId: TAB_ID,
    bodyLen: body.length,
  }
  remember(ev.id)
  lastEventAt = new Date().toISOString()
  lastEventId = ev.id
  eventCount += 1
  const envelope: TransportEnvelope = {
    id: ev.id,
    channel: ev.channel,
    from: ev.from,
    body: ev.body,
    createdAt: ev.createdAt,
    tabId: ev.tabId,
    lattice_sync: false,
    hold: "HOLD_VYRNA_UNSYNC",
    type: ev.type,
    bodyLen: ev.bodyLen,
  }
  const pub = reg.publish(envelope)
  if (pub.ok) {
    metaLog(`publish · id=${ev.id.slice(0, 8)} · ch=${ev.channel} · len=${ev.bodyLen} · via=${pub.via.includes("relay-daemon") ? "broadcast+relay" : "broadcast"}`)
  } else {
    metaLog("publish failed (BroadcastChannel)")
  }
  return ev
}

/** Read-only registry view for the console inspection API (ids / kinds / connected only). */
export function getWhisperRegistryInfo(): {
  status: ReturnType<TransportRegistry["status"]>
  transports: Array<{ id: string; kind: string; connected: boolean }>
} {
  const reg = ensureRegistry()
  return {
    status: reg.status(),
    transports: reg.list().map((t) => ({ id: t.id, kind: t.kind, connected: t.isConnected() })),
  }
}

export function subscribeWhisperBridge(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Start multi-tab bridge. Idempotent.
 * Binds window.signalframe.bridge.status() when possible.
 */
export function startWhisperBridge(opts?: { sse?: boolean; channel?: WhisperBridgeChannel | "all" }): WhisperBridgeStatus {
  if (typeof window === "undefined") {
    return getWhisperBridgeStatus()
  }
  const reg = ensureRegistry()
  if (!started) {
    started = true
    inboundUnsub = reg.onInbound((msg) => {
      const ev = normalizeIncoming(msg.raw, msg.source)
      if (!ev) return
      if (msg.source === "broadcast") {
        metaLog(`recv BC · id=${ev.id.slice(0, 8)} · ch=${ev.channel} · len=${ev.bodyLen ?? 0} · fromTab=${ev.tabId}`)
      } else if (msg.source === "relay") {
        metaLog(`recv RELAY · id=${ev.id.slice(0, 8)} · ch=${ev.channel} · len=${ev.bodyLen ?? 0}`)
      } else {
        metaLog(`recv SSE · id=${ev.id.slice(0, 8)} · ch=${ev.channel} · len=${ev.bodyLen ?? 0}`)
      }
      emit(ev, true)
    })
    // startAll wires each transport's onInbound into the registry fan-in.
    reg.startAll({ channel: opts?.channel || "whisper" })
    if (opts?.sse === false) {
      reg.get("sse-bus-stream")?.stop()
    }
    bindSignalFrameBridgeApi()
    metaLog(`started · transport=${transportLabel()} · badge=LOCAL MULTI-TAB`)
  }
  return getWhisperBridgeStatus()
}

export function stopWhisperBridge(): void {
  try {
    inboundUnsub?.()
  } catch {
    /* ignore */
  }
  inboundUnsub = null
  ensureRegistry().stopAll()
  started = false
  metaLog("stopped")
}

/** Test-only: swap registry (behavioral equivalence harness). */
export function __setWhisperRegistryForTests(reg: TransportRegistry | null): void {
  stopWhisperBridge()
  registry = reg
  lastEventAt = null
  lastEventId = null
  eventCount = 0
  seenIds.clear()
}

function bindSignalFrameBridgeApi(): void {
  if (typeof window === "undefined") return
  const w = window as unknown as {
    signalframe?: Record<string, unknown>
  }
  if (!w.signalframe) {
    w.signalframe = {}
  }
  const prevStatus = w.signalframe.status
  w.signalframe.bridge = {
    status: () => getWhisperBridgeStatus(),
    publish: (body: string, channel?: WhisperBridgeChannel) =>
      publishWhisperBridgeEvent({ body, channel: channel || "whisper", from: "signalframe.bridge" }),
    start: () => startWhisperBridge(),
    stop: () => stopWhisperBridge(),
  }
  if (typeof prevStatus === "function") {
    w.signalframe.status = () => {
      const base = (prevStatus as () => unknown)()
      return {
        ...(typeof base === "object" && base ? base : { status: base }),
        bridge: getWhisperBridgeStatus(),
        lattice_sync: false,
        hold: "HOLD_VYRNA_UNSYNC",
      }
    }
  }
}

declare global {
  interface Window {
    signalframe?: Record<string, unknown> & {
      bridge?: {
        status: () => WhisperBridgeStatus
        publish: (body: string, channel?: WhisperBridgeChannel) => WhisperBridgeEvent | null
        start: () => WhisperBridgeStatus
        stop: () => void
      }
    }
  }
}
