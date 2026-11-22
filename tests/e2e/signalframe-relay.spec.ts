/**
 * RelayDaemon end-to-end: hub route mints a ticket → real daemon process authenticates it →
 * two sockets relay an envelope. Requires SIGNALFRAME_RELAY_URL in the hub env
 * (e.g. `SIGNALFRAME_RELAY_URL=ws://127.0.0.1:8795/relay npm run test:e2e -- tests/e2e/signalframe-relay.spec.ts`).
 * The spec spawns the daemon itself with the run's HUB_API_TOKEN. Skips (does not fake) when unset.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { spawn, type ChildProcess } from "node:child_process"
// @ts-ignore — ws ships no bundled types here
import WebSocket from "ws"
import { api, hubToken } from "./helpers"

const RELAY_URL = process.env.SIGNALFRAME_RELAY_URL?.trim()

test.describe("signalframe relay daemon", () => {
  test.skip(!RELAY_URL, "SIGNALFRAME_RELAY_URL not set for this run")
  let proc: ChildProcess | null = null

  test.beforeAll(async () => {
    const port = new URL(RELAY_URL!.replace(/^ws/, "http")).port
    proc = spawn(process.execPath, ["server/relay-daemon/index.mjs"], {
      env: { ...process.env, HUB_API_TOKEN: hubToken(), SIGNALFRAME_RELAY_PORT: port, SIGNALFRAME_RELAY_HOST: "127.0.0.1" },
      stdio: ["ignore", "pipe", "pipe"],
    })
    await new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("daemon did not start")), 10_000)
      proc!.stdout!.on("data", (d: Buffer) => {
        if (d.toString().includes("listening")) {
          clearTimeout(t)
          resolve()
        }
      })
      proc!.once("exit", (c) => reject(new Error(`daemon exited ${c}`)))
    })
  })
  test.afterAll(() => {
    proc?.kill("SIGTERM")
  })

  test("GET reports measured reachability; POST mints a ticket the daemon accepts", async () => {
    const st = await api("/api/signalframe/relay")
    expect(st.status).toBe(200)
    const relay = st.json.relay as Record<string, unknown>
    expect(relay).toMatchObject({ configured: true, reachable: true, url: RELAY_URL })
    expect(JSON.stringify(st.json)).not.toContain(hubToken())

    const anon = await api("/api/signalframe/relay", { method: "POST", token: false, headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "ticket" }) })
    expect([401, 403]).toContain(anon.status)

    const mint = async () => {
      const r = await api("/api/signalframe/relay", { method: "POST", body: JSON.stringify({ action: "ticket" }) })
      expect(r.status).toBe(200)
      expect(JSON.stringify(r.json)).not.toContain(hubToken())
      return r.json as { url: string; ticket: string }
    }
    const connect = async () => {
      const { url, ticket } = await mint()
      const ws = new WebSocket(url)
      await new Promise((res, rej) => {
        ws.once("open", res)
        ws.once("error", rej)
      })
      const hello = new Promise<any>((res) => ws.once("message", (d: Buffer) => res(JSON.parse(d.toString()))))
      ws.send(JSON.stringify({ type: "auth", ticket }))
      expect((await hello).type).toBe("hello")
      return ws
    }
    const a = await connect()
    const b = await connect()
    const got = new Promise<any>((res) => b.once("message", (d: Buffer) => res(JSON.parse(d.toString()))))
    a.send(JSON.stringify({ type: "publish", envelope: { id: "e2e-relay-1", channel: "whisper", body: "e2e relay", from: "op", tabId: "a" } }))
    const ev = await got
    expect(ev).toMatchObject({ type: "event", envelope: { id: "e2e-relay-1", body: "e2e relay", lattice_sync: false } })
    a.close()
    b.close()

    const after = await api("/api/signalframe/relay")
    expect(Number((after.json.relay as Record<string, unknown>).relayed)).toBeGreaterThanOrEqual(1)
  })
})
