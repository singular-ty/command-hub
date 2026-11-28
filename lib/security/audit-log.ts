/**
 * Append-only, hash-chained, HMAC-signed JSONL audit log (security batch 2026-11-27).
 * Each record: { seq, ts, stream, event, data, prev, hash, sig }
 *   hash = sha256(prev + canonical JSON of {seq, ts, stream, event, data})
 *   sig  = HMAC-SHA256(key, hash)
 * Key: AUDIT_LOG_HMAC_KEY (>= 32 chars) or a 0600 key file generated under
 * local-data/secrets/audit-hmac.key. verifyAuditLog() recomputes the chain and every sig.
 * Used by the live shell and the sensor-response lane.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "crypto"
import fs from "fs"
import path from "path"

export interface AuditRecord {
  seq: number
  ts: string
  stream: string
  event: string
  data: Record<string, unknown>
  prev: string
  hash: string
  sig: string
}

const GENESIS = "0".repeat(64)

export function auditDir(): string {
  return process.env.AUDIT_LOG_DIR?.trim() || path.join(process.cwd(), "local-data", "audit")
}

function keyFile(): string {
  return path.join(process.cwd(), "local-data", "secrets", "audit-hmac.key")
}

export function auditKey(): Buffer {
  const env = process.env.AUDIT_LOG_HMAC_KEY?.trim()
  if (env && env.length >= 32) return Buffer.from(env, "utf8")
  const f = keyFile()
  try {
    const k = fs.readFileSync(f, "utf8").trim()
    if (k.length >= 64) return Buffer.from(k, "hex")
  } catch {
    /* create below */
  }
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const k = crypto.randomBytes(32).toString("hex")
  fs.writeFileSync(f, k + "\n", { mode: 0o600, flag: "wx" })
  return Buffer.from(k, "hex")
}

export function canonical(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`
  const o = v as Record<string, unknown>
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`
}

function streamFile(stream: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(stream)) throw new Error("bad_audit_stream")
  return path.join(auditDir(), `${stream}.jsonl`)
}

function lastRecord(file: string): AuditRecord | null {
  try {
    const txt = fs.readFileSync(file, "utf8").trimEnd()
    if (!txt) return null
    return JSON.parse(txt.slice(txt.lastIndexOf("\n") + 1)) as AuditRecord
  } catch {
    return null
  }
}

export function appendAudit(stream: string, event: string, data: Record<string, unknown>, now = new Date()): AuditRecord {
  const file = streamFile(stream)
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const last = lastRecord(file)
  const body = { seq: (last?.seq ?? 0) + 1, ts: now.toISOString(), stream, event, data }
  const prev = last?.hash ?? GENESIS
  const hash = crypto.createHash("sha256").update(prev + canonical(body)).digest("hex")
  const sig = crypto.createHmac("sha256", auditKey()).update(hash).digest("hex")
  const rec: AuditRecord = { ...body, prev, hash, sig }
  fs.appendFileSync(file, JSON.stringify(rec) + "\n", { mode: 0o600 })
  return rec
}

export function readAudit(stream: string, limit = 200): AuditRecord[] {
  try {
    const lines = fs.readFileSync(streamFile(stream), "utf8").split("\n").filter(Boolean)
    return lines.slice(-limit).map((l) => JSON.parse(l) as AuditRecord)
  } catch {
    return []
  }
}

export function verifyAuditLog(stream: string): { ok: true; count: number } | { ok: false; count: number; brokenAt: number; reason: string } {
  let lines: string[]
  try {
    lines = fs.readFileSync(streamFile(stream), "utf8").split("\n").filter(Boolean)
  } catch {
    return { ok: true, count: 0 }
  }
  const key = auditKey()
  let prev = GENESIS
  for (let i = 0; i < lines.length; i++) {
    let r: AuditRecord
    try {
      r = JSON.parse(lines[i]) as AuditRecord
    } catch {
      return { ok: false, count: lines.length, brokenAt: i + 1, reason: "unparseable" }
    }
    if (r.prev !== prev) return { ok: false, count: lines.length, brokenAt: r.seq ?? i + 1, reason: "chain_break" }
    const body = { seq: r.seq, ts: r.ts, stream: r.stream, event: r.event, data: r.data }
    const h = crypto.createHash("sha256").update(prev + canonical(body)).digest("hex")
    if (h !== r.hash) return { ok: false, count: lines.length, brokenAt: r.seq, reason: "hash_mismatch" }
    const s = crypto.createHmac("sha256", key).update(h).digest()
    const given = Buffer.from(String(r.sig), "hex")
    if (given.length !== s.length || !crypto.timingSafeEqual(s, given)) return { ok: false, count: lines.length, brokenAt: r.seq, reason: "bad_signature" }
    prev = r.hash
  }
  return { ok: true, count: lines.length }
}
