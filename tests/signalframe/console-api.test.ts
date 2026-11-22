/**
 * G — window.signalframe inspection API: read-only by default, redacted, mutators gated.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach } from "vitest"
import {
  installSignalFrameConsoleApi,
  setConsoleSources,
  recordConsoleEvent,
  redactForConsole,
  gateCommandHubDev,
  __resetConsoleApiForTests,
} from "@/lib/signalframe/console-api"
import type { Frame } from "@/types/signalframe"

const SECRET = "hub-secret-0123456789abcdef0123456789"
const BODY = "the quick private operator message body"

function frame(id: string): Frame {
  return {
    id,
    title: "Frame " + id,
    messages: [
      { id: "m1", rawContent: BODY, displayContent: BODY, processing: {} as never, timestamp: "2026-11-22T00:00:00.000Z", sender: "user", type: "text", metadata: { tokens: 12, model: "local" } },
    ],
    metadata: { sourcePingCount: 0, syncState: "unknown", mirrorStatus: "none", timestampDrift: 0, lastActivity: "2026-11-22T00:00:00.000Z" } as never,
    position: { x: 1, y: 2 },
    size: { width: 300, height: 200 },
    isActive: true,
    isMinimized: false,
    inputMode: "RAW" as never,
    theme: {} as never,
  }
}

type SF = Record<string, any>
let store: Map<string, string>
let allowed: boolean
let calls: string[]

function setup(): SF {
  const sf: SF = {
    status: () => ({ status: "active", core: "ghostlight.core", apiToken: SECRET }),
    whisper: (m: string) => calls.push("whisper:" + m.length),
    vision: () => calls.push("vision"),
    addInjection: () => calls.push("inject"),
    ghostlog: { write: () => calls.push("ghostlog") },
    _heimdall: { storeSymbolicMemory: () => calls.push("heimdall") },
    bridge: { status: () => ({ transport: "broadcast" }), publish: () => calls.push("publish"), start: () => calls.push("start"), stop: () => calls.push("stop") },
  }
  installSignalFrameConsoleApi(sf)
  return sf
}

beforeEach(() => {
  __resetConsoleApiForTests()
  store = new Map()
  allowed = false
  calls = []
  setConsoleSources({
    frames: () => [frame("f1"), frame("f2")],
    bridgeStatus: () => ({ transport: "both", eventCount: 3, cookie: "sid=abc" }),
    registry: () => ({ status: { transport: "both", relay: false }, transports: [{ id: "broadcast-channel", kind: "broadcast", connected: true }, { id: "sse-bus-stream", kind: "sse", connected: false }] }),
    fetchJson: async (p) =>
      p.includes("session")
        ? { status: 200, json: { bus: { mode: "authenticated", label: "AUTHENTICATED OPERATOR BUS" }, session: true, csrfToken: SECRET } }
        : { status: 200, json: { relay: { configured: true, reachable: false, url: "ws://127.0.0.1:8795/relay", ticket: "r1.1.p.n.s" } } },
    devAllowed: () => allowed,
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  })
})

describe("read API", () => {
  it("status keeps core fields, adds spine summary, redacts secrets", () => {
    const sf = setup()
    const st = sf.status()
    expect(st).toMatchObject({ status: "active", core: "ghostlight.core", lattice_sync: false, hold: "HOLD_VYRNA_UNSYNC" })
    expect(st.spine).toMatchObject({ frames: 2, transports: ["broadcast:up", "sse:down"], devMode: false })
    expect(JSON.stringify(st)).not.toContain(SECRET)
  })

  it("frames.list / inspect return metadata only, never bodies", () => {
    const sf = setup()
    const l = sf.frames.list()
    expect(l.count).toBe(2)
    expect(l.frames[0]).toMatchObject({ id: "f1", messageCount: 1 })
    const i = sf.inspect("f1")
    expect(i.ok).toBe(true)
    expect(i.messages[0]).toMatchObject({ id: "m1", rawLen: BODY.length, model: "local", tokenCount: 12 })
    expect(JSON.stringify(l) + JSON.stringify(i)).not.toContain(BODY)
    expect(sf.inspect("nope")).toMatchObject({ ok: false, error: "frame_not_found" })
    expect(sf.inspect(undefined)).toMatchObject({ ok: false, error: "frame_id_required" })
  })

  it("mesh.status / transports / events.recent are measured and redacted", async () => {
    const sf = setup()
    const m = await sf.mesh.status()
    expect(m.bus).toMatchObject({ mode: "authenticated", signedIn: true })
    expect(m.relay).toMatchObject({ configured: true, reachable: false, ticket: "[redacted]" })
    expect(m.bridge.cookie).toBe("[redacted]")
    expect(JSON.stringify(m)).not.toContain(SECRET)
    expect(sf.transports().transports).toHaveLength(2)
    recordConsoleEvent({ id: "e1", channel: "whisper", from: "tab", source: "broadcast", body: BODY })
    const ev = sf.events.recent(5)
    expect(ev.events[0]).toMatchObject({ id: "e1", bodyLen: BODY.length })
    expect(JSON.stringify(ev)).not.toContain(BODY)
  })

  it("frames source missing → honest error, not fake list", () => {
    __resetConsoleApiForTests()
    const sf = setup()
    expect(sf.frames.list()).toMatchObject({ ok: false, error: "frames_source_not_registered" })
  })
})

describe("developer mode gate", () => {
  it("mutators refuse without dev mode; enable() refused when not allowed", () => {
    const sf = setup()
    expect(sf.whisper("hi")).toMatchObject({ error: "developer_mode_required" })
    expect(sf.vision("x")).toMatchObject({ error: "developer_mode_required" })
    expect(sf.addInjection("x")).toMatchObject({ error: "developer_mode_required" })
    expect(sf.ghostlog.write({})).toMatchObject({ error: "developer_mode_required" })
    expect(sf.bridge.publish("x")).toMatchObject({ error: "developer_mode_required" })
    expect(sf.bridge.status()).toEqual({ transport: "broadcast" }) // reads stay open
    expect(sf._heimdall).toBeNull()
    expect(sf.dev.enable()).toMatchObject({ ok: false, error: "developer_mode_not_allowed" })
    expect(calls).toEqual([])
  })

  it("explicit enable() in an allowed build unlocks mutators; disable() re-locks", () => {
    allowed = true
    const sf = setup()
    expect(sf.whisper("hi")).toMatchObject({ error: "developer_mode_required" }) // allowed ≠ enabled
    expect(sf.dev.enable()).toMatchObject({ ok: true, devMode: true })
    sf.whisper("hi")
    sf.bridge.publish("x")
    expect(typeof sf._heimdall.storeSymbolicMemory).toBe("function")
    expect(calls).toEqual(["whisper:2", "publish"])
    sf.dev.disable()
    expect(sf.bridge.stop()).toMatchObject({ error: "developer_mode_required" })
  })

  it("a re-bound bridge (stop/start) is gated again; install is idempotent", () => {
    const sf = setup()
    sf.bridge = { status: () => ({}), publish: () => calls.push("publish2") }
    expect(sf.bridge.publish("x")).toMatchObject({ error: "developer_mode_required" })
    installSignalFrameConsoleApi(sf)
    expect(sf.status().core).toBe("ghostlight.core")
    expect(calls).toEqual([])
  })

  it("CommandHubDev.whisper gated", () => {
    const dev: Record<string, any> = { whisper: async () => calls.push("chd") }
    gateCommandHubDev(dev)
    expect(dev.whisper("x")).toMatchObject({ error: "developer_mode_required" })
    expect(calls).toEqual([])
  })
})

describe("redactForConsole", () => {
  it("redacts secret keys and secret-looking values, keeps token counts", () => {
    const r = redactForConsole({
      hubToken: SECRET,
      Authorization: "x",
      nested: { apiKey: "k", privateKey: "p", cookie: "c", ok: "fine" },
      note: "Bearer abc.def",
      jwt: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig",
      pem: "-----BEGIN RSA PRIVATE KEY-----\nMII",
      gh: "ghp_abcdefghijklmnopqrstuvwxyz012345",
      tokens: 5,
      tokenCount: 7,
      fn: () => 1,
    }) as Record<string, any>
    expect(r).toMatchObject({ hubToken: "[redacted]", Authorization: "[redacted]", note: "[redacted]", jwt: "[redacted]", pem: "[redacted]", gh: "[redacted]", tokens: 5, tokenCount: 7 })
    expect(r.nested).toEqual({ apiKey: "[redacted]", privateKey: "[redacted]", cookie: "[redacted]", ok: "fine" })
    expect("fn" in r).toBe(false)
  })
  it("handles cycles", () => {
    const a: Record<string, unknown> = { x: 1 }
    a.self = a
    expect((redactForConsole(a) as Record<string, unknown>).self).toBe("[cycle]")
  })
})
