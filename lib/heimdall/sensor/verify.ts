/**
 * Signed sensor → hub request verification (sensor architecture §5.3). All checks fail closed:
 *   signature over  METHOD \n PATH \n TS \n NONCE \n SEQ \n BOOT \n sha256(body)
 *   |now - ts| <= 60 s · nonce unseen (bounded, persisted) · seq strictly increasing per
 *   sensor_id + boot_id (persisted) · sensor registered and not revoked · body <= 32 KiB ·
 *   per-sensor token-bucket rate limit with a drop counter.
 * Headers: x-heimdall-sensor, x-heimdall-ts (ms epoch), x-heimdall-nonce, x-heimdall-seq,
 *          x-heimdall-boot, x-heimdall-signature (hex for HMAC, base64 DER for ECDSA).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"
import { getSensor, SENSOR_ID_RE, type SensorEntry } from "./registry"

export const SENSOR_MAX_BODY = 32 * 1024
export const SENSOR_TS_WINDOW_MS = 60_000
const NONCE_CAP = 5000

interface SensorState {
  nonces: Record<string, number> // nonce → ts
  seq: Record<string, number> // `${sensor}|${boot}` → last seq
  drops: Record<string, number> // sensor → dropped (rate limited) count
}

export function statePath(): string {
  return process.env.HEIMDALL_SENSOR_STATE?.trim() || path.join(process.cwd(), "local-data", "heimdall", "sensor-state.json")
}

function readState(): SensorState {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), "utf8")) as Partial<SensorState>
    return { nonces: s.nonces ?? {}, seq: s.seq ?? {}, drops: s.drops ?? {} }
  } catch {
    return { nonces: {}, seq: {}, drops: {} }
  }
}

function writeState(s: SensorState): void {
  const f = statePath()
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.tmp.${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 })
  fs.renameSync(tmp, f)
}

export function canonicalSigningString(p: { method: string; path: string; ts: string; nonce: string; seq: string; boot: string; body: string | Buffer }): string {
  const bodyHash = crypto.createHash("sha256").update(p.body).digest("hex")
  return [p.method.toUpperCase(), p.path, p.ts, p.nonce, p.seq, p.boot, bodyHash].join("\n")
}

function verifySig(sensor: SensorEntry, msg: string, sig: string): boolean {
  try {
    if (sensor.alg === "hmac-sha256") {
      const want = crypto.createHmac("sha256", Buffer.from(sensor.secret_hex!, "hex")).update(msg).digest()
      const got = Buffer.from(sig, "hex")
      return got.length === want.length && crypto.timingSafeEqual(want, got)
    }
    if (sensor.alg === "ecdsa-p256-sha256") {
      return crypto.verify("sha256", Buffer.from(msg), crypto.createPublicKey(sensor.public_key_pem!), Buffer.from(sig, "base64"))
    }
  } catch {
    return false
  }
  return false
}

// token bucket per sensor (in-process; drops are persisted so flooding is visible)
const BUCKETS = new Map<string, { tokens: number; at: number }>()
function takeToken(sensor: string, now: number): boolean {
  const rate = Number(process.env.HEIMDALL_SENSOR_RATE_PER_SEC) || 20
  const burst = Number(process.env.HEIMDALL_SENSOR_BURST) || 60
  const b = BUCKETS.get(sensor) ?? { tokens: burst, at: now }
  b.tokens = Math.min(burst, b.tokens + ((now - b.at) / 1000) * rate)
  b.at = now
  if (b.tokens < 1) {
    BUCKETS.set(sensor, b)
    return false
  }
  b.tokens -= 1
  BUCKETS.set(sensor, b)
  return true
}

export function _resetSensorBucketsForTests(): void {
  BUCKETS.clear()
}

export type SensorVerify =
  | { ok: true; sensor: SensorEntry; seq: number; boot: string; drops: number }
  | { ok: false; status: number; error: string }

export function verifySensorRequest(req: Request, rawBody: string, now = Date.now()): SensorVerify {
  const h = (k: string) => req.headers.get(k) ?? ""
  const sensorId = h("x-heimdall-sensor")
  const ts = h("x-heimdall-ts")
  const nonce = h("x-heimdall-nonce")
  const seqS = h("x-heimdall-seq")
  const boot = h("x-heimdall-boot")
  const sig = h("x-heimdall-signature")
  if (Buffer.byteLength(rawBody) > SENSOR_MAX_BODY) return { ok: false, status: 413, error: "body_too_large" }
  if (!SENSOR_ID_RE.test(sensorId) || !/^\d{10,16}$/.test(ts) || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce) || !/^\d{1,15}$/.test(seqS) || !/^[A-Za-z0-9-]{8,64}$/.test(boot) || !sig) {
    return { ok: false, status: 401, error: "missing_or_malformed_signature_headers" }
  }
  const sensor = getSensor(sensorId)
  if (!sensor) return { ok: false, status: 401, error: "unknown_sensor" }
  if (sensor.revoked) return { ok: false, status: 403, error: "sensor_revoked" }
  let pathname = ""
  try {
    pathname = new URL(req.url).pathname
  } catch {
    return { ok: false, status: 400, error: "bad_url" }
  }
  const msg = canonicalSigningString({ method: req.method, path: pathname, ts, nonce, seq: seqS, boot, body: rawBody })
  if (!verifySig(sensor, msg, sig)) return { ok: false, status: 401, error: "bad_signature" }
  if (Math.abs(now - Number(ts)) > SENSOR_TS_WINDOW_MS) return { ok: false, status: 401, error: "stale_timestamp" }
  const st = readState()
  for (const [n, t] of Object.entries(st.nonces)) if (now - t > 2 * SENSOR_TS_WINDOW_MS) delete st.nonces[n]
  const nkey = `${sensorId}|${nonce}`
  if (st.nonces[nkey] !== undefined) return { ok: false, status: 409, error: "nonce_replayed" }
  const skey = `${sensorId}|${boot}`
  const seq = Number(seqS)
  if (st.seq[skey] !== undefined && seq <= st.seq[skey]) return { ok: false, status: 409, error: "seq_not_increasing" }
  if (!takeToken(sensorId, now)) {
    st.drops[sensorId] = (st.drops[sensorId] ?? 0) + 1
    writeState(st)
    return { ok: false, status: 429, error: "rate_limited" }
  }
  st.nonces[nkey] = now
  const keys = Object.keys(st.nonces)
  if (keys.length > NONCE_CAP) for (const k of keys.slice(0, keys.length - NONCE_CAP)) delete st.nonces[k]
  st.seq[skey] = seq
  writeState(st)
  return { ok: true, sensor, seq, boot, drops: st.drops[sensorId] ?? 0 }
}

/** Client-side signer (used by the sensor reference client and the tests). */
export function signSensorRequest(p: { secretHex?: string; privateKeyPem?: string; method: string; path: string; ts: string; nonce: string; seq: string; boot: string; body: string }): string {
  const msg = canonicalSigningString(p)
  if (p.secretHex) return crypto.createHmac("sha256", Buffer.from(p.secretHex, "hex")).update(msg).digest("hex")
  if (p.privateKeyPem) return crypto.sign("sha256", Buffer.from(msg), crypto.createPrivateKey(p.privateKeyPem)).toString("base64")
  throw new Error("no signing key")
}
