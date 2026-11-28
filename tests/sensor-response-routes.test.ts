import crypto from "crypto"
import fs from "fs"
import os from "os"
import path from "path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { writeRegistry } from "@/lib/heimdall/sensor/registry"
import { signSensorRequest, _resetSensorBucketsForTests } from "@/lib/heimdall/sensor/verify"
import { TEST_HUB_TOKEN } from "./helpers/hub-auth"

const SECRET = crypto.randomBytes(32).toString("hex")
const APPROVER = "test-approver-token-0123456789abcdef0123"
const MINTER = "test-minter-token-0123456789abcdef012345"
const BOOT = "boot-route-0001"
let dir = ""
let seq = 0
const env0 = { ...process.env }

function signedReq(url: string, method: "POST" | "GET", body: string) {
  seq += 1
  const ts = String(Date.now())
  const nonce = crypto.randomBytes(16).toString("hex")
  const p = new URL(url).pathname
  const sig = signSensorRequest({ secretHex: SECRET, method, path: p, ts, nonce, seq: String(seq), boot: BOOT, body })
  return new Request(url, {
    method,
    ...(method === "POST" ? { body } : {}),
    headers: { authorization: `Bearer ${TEST_HUB_TOKEN}`, "content-type": "application/json", "x-heimdall-sensor": "lin-01", "x-heimdall-ts": ts, "x-heimdall-nonce": nonce, "x-heimdall-seq": String(seq), "x-heimdall-boot": BOOT, "x-heimdall-signature": sig },
  })
}
const ev = (over: Record<string, unknown>) => ({ schema: "heimdall.sensor.v1", sensor_id: "lin-01", boot_id: BOOT, seq: seq + 1, ts: new Date().toISOString(), host: "route-host", source: "auditd", sources: ["procfs"], severity: "critical", category: "execution", summary: "known-bad dropper", known_bad: true, deterministic: true, rule_id: "R-1", ...over })

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sensor-routes-"))
  Object.assign(process.env, {
    HUB_API_TOKEN: TEST_HUB_TOKEN, HUB_APPROVER_TOKEN: APPROVER, HUB_MINT_TOKEN: MINTER,
    HEIMDALL_SENSOR_REGISTRY: path.join(dir, "sensors.json"), HEIMDALL_SENSOR_STATE: path.join(dir, "state.json"),
    HEIMDALL_RESPONSE_DIR: path.join(dir, "response"), AUDIT_LOG_DIR: path.join(dir, "audit"), AUDIT_LOG_HMAC_KEY: "b".repeat(48),
    COMMANDER_TOKEN_SECRET: "d".repeat(48), COMMANDER_NONCE_STORE: path.join(dir, "n.jsonl"), HEIMDALL_LOCAL_HOST: "route-host",
    BRAIN_DATA_DIR: path.join(dir, "brain"), BRAIN_MODEL_MODE: "off", BRAIN_EMBEDDER: "local",
  })
  writeRegistry([{ sensor_id: "lin-01", alg: "hmac-sha256", secret_hex: SECRET }])
  _resetSensorBucketsForTests()
})
afterAll(() => {
  process.env = { ...env0 }
  fs.rmSync(dir, { recursive: true, force: true })
})

describe("signed ingest → automatic Tier A → reversal / approval / orders", () => {
  let actionId = ""
  let alertSeq = 0
  const file = () => path.join(dir, "drop.sh")
  it("a signed critical known-bad event auto-quarantines (no approval)", async () => {
    fs.writeFileSync(file(), "#!/bin/sh\necho hi\n", { mode: 0o755 })
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const r = await POST(signedReq("http://127.0.0.1:3000/api/security/sensor/ingest", "POST", JSON.stringify(ev({ target: { type: "file", path: file() } }))))
    const j = await r.json()
    expect(r.status).toBe(200)
    expect(j.response).toMatchObject({ decision: "applied", reason: "tier_a" })
    expect(fs.statSync(file()).mode & 0o111).toBe(0)
    actionId = j.response.action_id
    alertSeq = j.stored.seq
  })
  it("status needs the hub token; reverse needs the approver principal (hub token refused)", async () => {
    const { GET, POST } = await import("@/app/api/security/response/route")
    expect((await GET(new Request("http://127.0.0.1:3000/api/security/response"))).status).not.toBe(200)
    const st = await (await GET(new Request("http://127.0.0.1:3000/api/security/response", { headers: { authorization: `Bearer ${TEST_HUB_TOKEN}` } }))).json()
    expect(st.active.map((a: { action_id: string }) => a.action_id)).toContain(actionId)
    const body = JSON.stringify({ op: "reverse", action_id: actionId })
    const hub = await POST(new Request("http://127.0.0.1:3000/api/security/response", { method: "POST", body, headers: { authorization: `Bearer ${TEST_HUB_TOKEN}`, "content-type": "application/json" } }))
    expect(hub.status).toBe(403)
    const ok = await POST(new Request("http://127.0.0.1:3000/api/security/response", { method: "POST", body, headers: { authorization: `Bearer ${APPROVER}`, "content-type": "application/json" } }))
    expect(ok.status).toBe(200)
    expect(fs.statSync(file()).mode & 0o777).toBe(0o755)
  })
  it("Tier B over the route without a Commander token is refused", async () => {
    const { POST } = await import("@/app/api/security/response/route")
    const r = await POST(new Request("http://127.0.0.1:3000/api/security/response", { method: "POST", body: JSON.stringify({ op: "tier_b", type: "delete_file", target: { path: file() } }), headers: { authorization: `Bearer ${TEST_HUB_TOKEN}`, "content-type": "application/json" } }))
    expect(r.status).toBe(403)
    expect(fs.existsSync(file())).toBe(true)
  })
  it("creates an SHDL approval from a stored alert (by seq only)", async () => {
    const { POST } = await import("@/app/api/security/response/approval/route")
    const mk = (b: unknown) => new Request("http://127.0.0.1:3000/api/security/response/approval", { method: "POST", body: JSON.stringify(b), headers: { authorization: `Bearer ${TEST_HUB_TOKEN}`, "content-type": "application/json" } })
    const r = await POST(mk({ alert_seq: alertSeq, action: "delete_file" }))
    const j = await r.json()
    expect(r.status).toBe(200)
    expect(j.approval).toMatchObject({ status: "pending", requestedBy: "principal:hub" })
    expect((await POST(mk({ alert_seq: 99999, action: "delete_file" }))).status).toBe(404)
    expect((await POST(mk({ alert_seq: alertSeq, action: "rm -rf" }))).status).toBe(400)
  })
  it("remote host events become orders the sensor pulls with a signed GET", async () => {
    const { POST } = await import("@/app/api/security/sensor/ingest/route")
    const r = await POST(signedReq("http://127.0.0.1:3000/api/security/sensor/ingest", "POST", JSON.stringify(ev({ host: "WIN-REMOTE", target: { type: "process", pid: 5555, image: "C:\\Users\\x\\AppData\\Local\\Temp\\a.exe" } }))))
    const j = await r.json()
    expect(j.response.decision).toBe("ordered")
    const { GET } = await import("@/app/api/security/sensor/actions/route")
    const unsigned = await GET(new Request("http://127.0.0.1:3000/api/security/sensor/actions", { headers: { authorization: `Bearer ${TEST_HUB_TOKEN}` } }))
    expect(unsigned.status).toBe(401)
    const o = await (await GET(signedReq("http://127.0.0.1:3000/api/security/sensor/actions", "GET", ""))).json()
    expect(o.orders.map((x: { action_id: string }) => x.action_id)).toEqual([j.response.action_id])
  })
})
