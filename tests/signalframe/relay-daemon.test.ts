/**
 * SignalFrame RelayDaemon — real daemon on an ephemeral loopback port, real `ws` clients.
 * No mocks of the daemon: tickets, auth, fan-out, limits and the client transport are exercised live.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
// @ts-ignore — ws ships no bundled types here
import WebSocket, { WebSocketServer } from "ws"
// @ts-ignore — plain ESM core
import * as core from "@/lib/signalframe/relay/core.mjs"
import { RelayDaemonTransport } from "@/lib/signalframe/transports/relay-daemon"
import { TransportRegistry } from "@/lib/signalframe/transports/registry"

const R = core as any
const TOKEN = "relay-test-token-" + "x".repeat(24)

type WS = any
function open(url: string, headers?: Record<string, string>): Promise<WS> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers })
    ws.once("open", () => resolve(ws))
    ws.once("error", reject)
    ws.once("unexpected-response", (_req: unknown, res: { statusCode: number }) => reject(new Error(`http_${res.statusCode}`)))
  })
}
function next(ws: WS): Promise<any> {
  return new Promise((resolve) => ws.once("message", (d: Buffer) => resolve(JSON.parse(d.toString()))))
}
function closed(ws: WS): Promise<{ code: number; reason: string }> {
  return new Promise((resolve) => ws.once("close", (code: number, reason: Buffer) => resolve({ code, reason: reason.toString() })))
}
async function authed(url: string, principal = "operator"): Promise<WS> {
  const ws = await open(url)
  const hello = next(ws)
  ws.send(JSON.stringify({ type: "auth", ticket: R.mintRelayTicket(TOKEN, principal).ticket }))
  expect((await hello).type).toBe("hello")
  return ws
}
const env = (id: string, body = "hi", channel = "whisper") => ({ id, channel, body, from: "op", tabId: "t1", createdAt: "2026-11-22T00:00:00.000Z" })

describe("relay tickets", () => {
  it("mint → verify ok; tamper, wrong token and expiry rejected", () => {
    const t = R.mintRelayTicket(TOKEN, "op-1", 1_000_000)
    expect(R.verifyRelayTicket(TOKEN, t.ticket, 1_000_000)).toMatchObject({ ok: true, principal: "op-1" })
    expect(R.verifyRelayTicket("other-token", t.ticket, 1_000_000)).toMatchObject({ ok: false, reason: "bad_signature" })
    expect(R.verifyRelayTicket(TOKEN, t.ticket.slice(0, -2) + "AA", 1_000_000).ok).toBe(false)
    expect(R.verifyRelayTicket(TOKEN, t.ticket, 1_000_000 + (R.TICKET_TTL_S + 1) * 1000)).toMatchObject({ ok: false, reason: "expired" })
    expect(R.mintRelayTicket(null, "x")).toBeNull()
  })

  it("daemon refuses to start without a token (fail closed)", async () => {
    await expect(R.createRelayDaemon({ token: "", WebSocketServer })).rejects.toThrow(/fail closed/)
  })
})

describe("relay daemon (live, loopback)", () => {
  let d: any
  let url: string
  beforeAll(async () => {
    d = await R.createRelayDaemon({ token: TOKEN, port: 0, WebSocketServer, allowedOrigins: ["http://127.0.0.1:3000"] })
    url = `ws://127.0.0.1:${d.port}/relay`
  })
  afterAll(async () => {
    await d?.close()
  })

  it("binds loopback and serves /health with honest scope", async () => {
    expect(d.host).toBe("127.0.0.1")
    const j = await (await fetch(`http://127.0.0.1:${d.port}/health`)).json()
    expect(j).toMatchObject({ ok: true, lattice_sync: false, hold: "HOLD_VYRNA_UNSYNC" })
    expect(j.scope).toMatch(/not a mesh/)
  })

  it("fans out to other authed peers only, stamps server principal, acks sender", async () => {
    const a = await authed(url, "alice")
    const b = await authed(url, "bob")
    const got = next(b)
    const ack = next(a)
    a.send(JSON.stringify({ type: "publish", envelope: env("e-1", "relay-body") }))
    const ev = await got
    expect(ev.type).toBe("event")
    expect(ev.envelope).toMatchObject({ id: "e-1", body: "relay-body", relayPrincipal: "alice", lattice_sync: false })
    expect(await ack).toMatchObject({ type: "ack", id: "e-1", peers: 1 })
    a.close()
    b.close()
  })

  it("rejects bad ticket, replayed ticket and non-auth first frame", async () => {
    const w1 = await open(url)
    const c1 = closed(w1)
    w1.send(JSON.stringify({ type: "auth", ticket: "r1.1.x.y.z" }))
    expect((await c1).code).toBe(4401)

    const t = R.mintRelayTicket(TOKEN, "op").ticket
    const w2 = await open(url)
    const h = next(w2)
    w2.send(JSON.stringify({ type: "auth", ticket: t }))
    expect((await h).type).toBe("hello")
    const w3 = await open(url)
    const c3 = closed(w3)
    w3.send(JSON.stringify({ type: "auth", ticket: t }))
    expect(await c3).toMatchObject({ code: 4401, reason: "ticket_replayed" })
    w2.close()

    const w4 = await open(url)
    const c4 = closed(w4)
    w4.send(JSON.stringify({ type: "publish", envelope: env("e-x") }))
    expect((await c4).code).toBe(4401)
  })

  it("refuses system channel, oversize frames and foreign browser origins", async () => {
    const a = await authed(url)
    let r = next(a)
    a.send(JSON.stringify({ type: "publish", envelope: env("e-s", "x", "system") }))
    expect(await r).toMatchObject({ type: "error", code: "unsupported_channel" })
    r = next(a)
    // Just over the 16 KiB app cap but under the ws maxPayload → structured error, socket stays open.
    a.send(JSON.stringify({ type: "publish", envelope: env("e-big", "x".repeat(16 * 1024 + 200)) }))
    expect(await r).toMatchObject({ type: "error", code: "payload_too_large" })
    // Beyond ws maxPayload → the socket is closed by the protocol layer (1009 message too big).
    const c = closed(a)
    a.send("x".repeat(20 * 1024))
    expect((await c).code).toBe(1009)
    await expect(open(url, { Origin: "https://evil.example" })).rejects.toThrow(/403/)
    const ok = await open(url, { Origin: "http://127.0.0.1:3000" })
    ok.close()
  })

  it("RelayDaemonTransport (client) authenticates via ticket and round-trips through the registry", async () => {
    const mk = (p: string) =>
      new RelayDaemonTransport({
        fetchTicket: async () => ({ ok: true, url, ticket: R.mintRelayTicket(TOKEN, p).ticket }),
        WebSocket: WebSocket as any,
      })
    const ta = mk("tab-a")
    const tb = mk("tab-b")
    const reg = new TransportRegistry()
    reg.register(tb)
    const seen: any[] = []
    reg.onInbound((m) => seen.push(m))
    reg.startAll()
    expect(await ta.connect()).toBe("open")
    await new Promise((r) => setTimeout(r, 150))
    expect(tb.isConnected()).toBe(true)
    expect(reg.status()).toMatchObject({ relay: true, transport: "none" })
    expect(ta.publish({ ...env("e-t", "via-transport"), tabId: "tab-a" })).toBe(true)
    await new Promise((r) => setTimeout(r, 150))
    expect(seen.map((s) => s.source)).toEqual(["relay"])
    expect(seen[0].raw).toMatchObject({ id: "e-t", body: "via-transport", relayPrincipal: "tab-a" })
    ta.stop()
    reg.stopAll()
    expect(tb.isConnected()).toBe(false)
  })

  it("client transport reports unavailable honestly when no ticket can be minted", async () => {
    const t = new RelayDaemonTransport({ fetchTicket: async () => ({ ok: false, reason: "relay_not_configured" }), WebSocket: WebSocket as any })
    expect(await t.connect()).toBe("unavailable")
    expect(t.reason).toBe("relay_not_configured")
    expect(t.publish(env("e-n") as any)).toBe(false)
  })
})
