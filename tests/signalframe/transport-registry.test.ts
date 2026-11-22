/**
 * WhisperMesh TransportRegistry — behavioral equivalence vs pre-abstraction bridge.
 * BroadcastChannel + SSE are the first registered transports.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { TransportRegistry } from "@/lib/signalframe/transports/registry"
import { BroadcastChannelTransport } from "@/lib/signalframe/transports/broadcast-channel"
import { SseTransport } from "@/lib/signalframe/transports/sse"
import type { TransportEnvelope, WhisperTransport, TransportInbound } from "@/lib/signalframe/transports/types"
import {
  __setWhisperRegistryForTests,
  startWhisperBridge,
  stopWhisperBridge,
  publishWhisperBridgeEvent,
  subscribeWhisperBridge,
  getWhisperBridgeStatus,
} from "@/lib/signalframe/whisper-bridge-client"

/** Minimal in-memory BroadcastChannel stand-in shared across instances with the same name. */
class FakeBC {
  static rooms = new Map<string, Set<FakeBC>>()
  onmessage: ((ev: { data: unknown }) => void) | null = null
  constructor(public name: string) {
    if (!FakeBC.rooms.has(name)) FakeBC.rooms.set(name, new Set())
    FakeBC.rooms.get(name)!.add(this)
  }
  postMessage(data: unknown) {
    for (const peer of FakeBC.rooms.get(this.name) || []) {
      if (peer === this) continue
      peer.onmessage?.({ data })
    }
  }
  close() {
    FakeBC.rooms.get(this.name)?.delete(this)
  }
}

class RecordingTransport implements WhisperTransport {
  readonly id: string
  readonly kind: "broadcast" | "sse"
  connected = false
  published: TransportEnvelope[] = []
  private handlers = new Set<(msg: TransportInbound) => void>()
  constructor(id: string, kind: "broadcast" | "sse") {
    this.id = id
    this.kind = kind
  }
  isConnected() {
    return this.connected
  }
  start() {
    this.connected = true
  }
  stop() {
    this.connected = false
  }
  publish(envelope: TransportEnvelope) {
    if (this.kind === "sse") return false
    this.published.push(envelope)
    return true
  }
  onInbound(handler: (msg: TransportInbound) => void) {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }
  /** Test: inject inbound */
  inject(raw: unknown) {
    const msg: TransportInbound = { raw, source: this.kind }
    for (const h of this.handlers) h(msg)
  }
}

describe("TransportRegistry", () => {
  it("registers BroadcastChannel + SSE as the default pair", () => {
    const reg = new TransportRegistry()
    reg.register(new BroadcastChannelTransport("t-a"))
    reg.register(new SseTransport("/api/x"))
    expect(reg.list().map((t) => t.kind).sort()).toEqual(["broadcast", "sse"])
  })

  it("status labels match pre-refactor transportLabel semantics", () => {
    const reg = new TransportRegistry()
    const bc = new RecordingTransport("broadcast-channel", "broadcast")
    const sse = new RecordingTransport("sse-bus-stream", "sse")
    reg.register(bc)
    reg.register(sse)
    expect(reg.status().transport).toBe("none")
    bc.start()
    expect(reg.status().transport).toBe("broadcast")
    sse.start()
    expect(reg.status().transport).toBe("both")
    bc.stop()
    expect(reg.status().transport).toBe("sse")
  })

  it("publish fans out only to transports that accept publish (BC, not SSE)", () => {
    const reg = new TransportRegistry()
    const bc = new RecordingTransport("broadcast-channel", "broadcast")
    const sse = new RecordingTransport("sse-bus-stream", "sse")
    reg.register(bc)
    reg.register(sse)
    bc.start()
    sse.start()
    const env: TransportEnvelope = {
      id: "e1",
      channel: "whisper",
      from: "op",
      body: "hello",
      createdAt: "2026-11-22T00:00:00.000Z",
      tabId: "tab1",
    }
    const r = reg.publish(env)
    expect(r.ok).toBe(true)
    expect(r.via).toEqual(["broadcast-channel"])
    expect(bc.published).toHaveLength(1)
    expect(sse.published).toHaveLength(0)
  })

  it("inbound from either transport reaches registry subscribers (fan-in)", () => {
    const reg = new TransportRegistry()
    const bc = new RecordingTransport("broadcast-channel", "broadcast")
    const sse = new RecordingTransport("sse-bus-stream", "sse")
    reg.register(bc)
    reg.register(sse)
    const seen: TransportInbound[] = []
    reg.onInbound((m) => seen.push(m))
    reg.startAll()
    bc.inject({ id: "a", body: "from-bc", channel: "whisper", tabId: "other" })
    sse.inject({ id: "b", body: "from-sse", channel: "whisper", tabId: "srv" })
    expect(seen.map((s) => (s.raw as { id: string }).id)).toEqual(["a", "b"])
  })
})

describe("whisper-bridge facade over registry (before/after equivalent)", () => {
  beforeEach(() => {
    FakeBC.rooms.clear()
    vi.stubGlobal("window", globalThis)
    vi.stubGlobal("BroadcastChannel", FakeBC)
    // EventSource unused when we inject via recording SSE — stub unavailable to avoid network
    vi.stubGlobal("EventSource", undefined)
    const reg = new TransportRegistry()
    reg.register(new BroadcastChannelTransport("signalframe-whisper"))
    reg.register(new SseTransport("/api/signalframe/bus/stream"))
    __setWhisperRegistryForTests(reg)
  })
  afterEach(() => {
    stopWhisperBridge()
    __setWhisperRegistryForTests(null)
    vi.unstubAllGlobals()
  })

  it("start + publish + subscribe delivers peer BC events and reports broadcast transport", () => {
    const got: string[] = []
    subscribeWhisperBridge((ev) => got.push(ev.body))
    const st = startWhisperBridge({ sse: false })
    expect(st.badge).toBe("LOCAL MULTI-TAB")
    expect(st.lattice_sync).toBe(false)
    expect(st.channelConnected).toBe(true)
    expect(st.transport).toBe("broadcast")

    const published = publishWhisperBridgeEvent({ body: "ping-body", channel: "whisper", from: "op" })
    expect(published?.body).toBe("ping-body")
    expect(published?.source).toBe("local")

    // Simulate a peer tab via a second BC on the same name
    const peer = new FakeBC("signalframe-whisper")
    peer.postMessage({
      id: "peer-1",
      channel: "whisper",
      from: "peer",
      body: "peer-hello",
      createdAt: "2026-11-22T00:00:00.000Z",
      tabId: "peer-tab",
      type: "whisper",
      lattice_sync: false,
      hold: "HOLD_VYRNA_UNSYNC",
    })
    expect(got).toContain("peer-hello")
    // Own publish does not echo to local subscribers (pre-refactor: publish didn't emit locally)
    expect(got).not.toContain("ping-body")

    const after = getWhisperBridgeStatus()
    expect(after.eventCount).toBeGreaterThanOrEqual(1)
    expect(after.lastEventId).toBeTruthy()
  })

  it("stop clears connected transports", () => {
    startWhisperBridge({ sse: false })
    expect(getWhisperBridgeStatus().channelConnected).toBe(true)
    stopWhisperBridge()
    expect(getWhisperBridgeStatus().channelConnected).toBe(false)
    expect(getWhisperBridgeStatus().transport).toBe("none")
  })
})
