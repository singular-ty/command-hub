import crypto from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { useTestHubToken } from "./helpers/hub-auth"
import { writeRegistry } from "@/lib/heimdall/sensor/registry"
import { signSensorRequest, _resetSensorBucketsForTests } from "@/lib/heimdall/sensor/verify"
import { verifyAuditLog, readAudit } from "@/lib/security/audit-log"

const URL_ = "http://127.0.0.1:3000/api/security/sensor/ingest"
const SECRET = crypto.randomBytes(32).toString("hex")
let dir = ""
let seq = 0
const BOOT = "boot-0001-aaaa"

function event(over: Record<string, unknown> = {}) {
  return { schema: "heimdall.sensor.v1", sensor_id: "win-desk-01", boot_id: BOOT, seq, ts: new Date().toISOString(), host: "DESK", source: "sysmon", severity: "high", category: "execution", summary: "encoded powershell", ...over }
}

function signed(body: string, o: { ts?: number; nonce?: string; seq?: number; secret?: string; sensor?: string; auth?: boolean } = {}) {
  const ts = String(o.ts ?? Date.now())
  const nonce = o.nonce ?? crypto.randomBytes(16).toString("hex")
  const s = String(o.seq ?? seq)
  const sig = signSensorRequest({ secretHex: o.secret ?? SECRET, method: "POST", path: "/api/security/sensor/ingest", ts, nonce, seq: s, boot: BOOT, body })
  const h: Record<string, string> = { "content-type": "application/json", "x-heimdall-sensor": o.sensor ?? "win-desk-01", "x-heimdall-ts": ts, "x-heimdall-nonce": nonce, "x-heimdall-seq": s, "x-heimdall-boot": BOOT, "x-heimdall-signature": sig }
  if (o.auth !== false) Object.assign(h, useTestHubToken())
  return new Request(URL_, { method: "POST", headers: h, body })
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sensor-ingest-"))
  process.env.HEIMDALL_SENSOR_REGISTRY = path.join(dir, "sensors.json")
  process.env.HEIMDALL_SENSOR_STATE = path.join(dir, "state.json")
  process.env.AUDIT_LOG_DIR = path.join(dir, "audit")
  process.env.AUDIT_LOG_HMAC_KEY = "k".repeat(48)
  writeRegistry([{ sensor_id: "win-desk-01", alg: "hmac-sha256", secret_hex: SECRET }])
  _resetSensorBucketsForTests()
  seq = 1
})
afterEach(() => {
  for (const k of ["HEIMDALL_SENSOR_REGISTRY", "HEIMDALL_SENSOR_STATE", "AUDIT_LOG_DIR", "AUDIT_LOG_HMAC_KEY", "HEIMDALL_SENSOR_BURST", "HEIMDALL_SENSOR_RATE_PER_SEC"]) delete process.env[k]
  fs.rmSync(dir, { recursive: true, force: true })
})

describe("IDS legacy ingest requires the hub token (N1)", () => {
  it("401 without token, 200 with token, refuses sensor-source spoof", async () => {
    const { POST } = await import("@/app/api/security/ids/ingest/route")
    const { NextRequest } = await import("next/server")
    const body = JSON.stringify({ severity: "critical", source: "x", message: "m" })
    const noAuth = await POST(new NextRequest("http://127.0.0.1:3000/api/security/ids/ingest", { method: "POST", body, headers: { "content-type": "application/json" } }))
    expect([401, 403, 503]).toContain(noAuth.status)
    process.env.HUB_API_TOKEN = "test-hub-token-0123456789abcdef0123456789"
    const ok = await POST(new NextRequest("http://127.0.0.1:3000/api/security/ids/ingest", { method: "POST", body, headers: { "content-type": "application/json", ...useTestHubToken() } }))
    expect(ok.status).toBe(200)
    const spoof = await POST(new NextRequest("http://127.0.0.1:3000/api/security/ids/ingest", { method: "POST", body: JSON.stringify({ source: "heimdall-sensor:sysmon", message: "fake" }), headers: { "content-type": "application/json", ...useTestHubToken() } }))
    expect(spoof.status).toBe(400)
  })
})

describe("signed sensor ingest (§5.3)", () => {
  it("accepts a correctly signed event and stores it in the signed chain", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const r = await POST(signed(JSON.stringify(event())))
    expect(r.status).toBe(200)
    const recs = readAudit("sensor-events")
    expect(recs.at(-1)?.data.summary).toBe("encoded powershell")
    expect(verifyAuditLog("sensor-events").ok).toBe(true)
  })
  it("requires the hub token too", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    delete process.env.HUB_API_TOKEN
    const r = await POST(signed(JSON.stringify(event()), { auth: false }))
    expect(r.status).not.toBe(200)
  })
  it("rejects bad signature, unknown sensor, revoked sensor", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    expect((await POST(signed(JSON.stringify(event()), { secret: crypto.randomBytes(32).toString("hex") }))).status).toBe(401)
    expect((await POST(signed(JSON.stringify(event({ sensor_id: "ghost" })), { sensor: "ghost" }))).status).toBe(401)
    writeRegistry([{ sensor_id: "win-desk-01", alg: "hmac-sha256", secret_hex: SECRET, revoked: true }])
    expect((await POST(signed(JSON.stringify(event())))).status).toBe(403)
  })
  it("rejects a tampered body (signature covers sha256(body))", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const req = signed(JSON.stringify(event()))
    const h = new Headers(req.headers)
    const r = await POST(new Request(URL_, { method: "POST", headers: h, body: JSON.stringify(event({ severity: "info" })) }))
    expect(r.status).toBe(401)
  })
  it("replay: same nonce refused; stale timestamp refused; seq must increase", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const body = JSON.stringify(event())
    const nonce = crypto.randomBytes(16).toString("hex")
    expect((await POST(signed(body, { nonce }))).status).toBe(200)
    expect((await POST(signed(body, { nonce }))).status).toBe(409) // nonce replay (persisted)
    seq = 2
    expect((await POST(signed(JSON.stringify(event()), { ts: Date.now() - 61_000 }))).status).toBe(401)
    seq = 1
    expect((await POST(signed(JSON.stringify(event())))).status).toBe(409) // seq not increasing
    seq = 5
    expect((await POST(signed(JSON.stringify(event())))).status).toBe(200)
  })
  it("strict schema and header/body identity binding", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    expect((await POST(signed(JSON.stringify(event({ evil: 1 }))))).status).toBe(400)
    seq = 2
    expect((await POST(signed(JSON.stringify({ ...event(), seq: 99 })))).status).toBe(400)
    seq = 3
    expect((await POST(signed(JSON.stringify(event({ target: { type: "process", pid: 4, Command: "x" } }))))).status).toBe(400)
  })
  it("size cap 32 KiB and per-sensor rate limit with drop counter", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    expect((await POST(signed(JSON.stringify(event({ summary: "x".repeat(40_000) }))))).status).toBe(413)
    process.env.HEIMDALL_SENSOR_BURST = "2"
    // Default refill is 20 tokens/sec. A slow runner can earn a token between posts and slip the burst.
    process.env.HEIMDALL_SENSOR_RATE_PER_SEC = "0.001"
    _resetSensorBucketsForTests()
    const codes: number[] = []
    for (let i = 0; i < 5; i++) {
      seq = 10 + i
      codes.push((await POST(signed(JSON.stringify(event())))).status)
    }
    expect(codes.filter((c) => c === 429).length).toBeGreaterThanOrEqual(2)
    const st = JSON.parse(fs.readFileSync(process.env.HEIMDALL_SENSOR_STATE!, "utf8"))
    expect(st.drops["win-desk-01"]).toBeGreaterThanOrEqual(2)
  })
  it("ECDSA P-256 sensors verify with only the public key", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" })
    writeRegistry([{ sensor_id: "win-desk-01", alg: "ecdsa-p256-sha256", public_key_pem: publicKey.export({ type: "spki", format: "pem" }).toString() }])
    const body = JSON.stringify(event())
    const ts = String(Date.now())
    const nonce = crypto.randomBytes(16).toString("hex")
    const sig = signSensorRequest({ privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), method: "POST", path: "/api/security/sensor/ingest", ts, nonce, seq: "1", boot: BOOT, body })
    const r = await POST(new Request(URL_, { method: "POST", body, headers: { ...useTestHubToken(), "content-type": "application/json", "x-heimdall-sensor": "win-desk-01", "x-heimdall-ts": ts, "x-heimdall-nonce": nonce, "x-heimdall-seq": "1", "x-heimdall-boot": BOOT, "x-heimdall-signature": sig } }))
    expect(r.status).toBe(200)
  })
})
