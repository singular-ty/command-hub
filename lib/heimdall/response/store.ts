/** Small signed JSON store helpers for the sensor-response lane (HMAC with the audit key). */
import crypto from "crypto"
import fs from "fs"
import path from "path"
import { auditKey, canonical } from "@/lib/security/audit-log"

export function responseDir(): string {
  return process.env.HEIMDALL_RESPONSE_DIR?.trim() || path.join(process.cwd(), "local-data", "heimdall", "response")
}

export function sha256Hex(s: string | Buffer): string {
  return crypto.createHash("sha256").update(s).digest("hex")
}

export function signPayload(v: unknown): string {
  return crypto.createHmac("sha256", auditKey()).update(canonical(v)).digest("hex")
}

export function verifyPayload(v: unknown, sig: unknown): boolean {
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) return false
  const want = Buffer.from(signPayload(v), "hex")
  return crypto.timingSafeEqual(want, Buffer.from(sig, "hex"))
}

export function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(responseDir(), file), "utf8")) as T
  } catch {
    return null
  }
}

export function writeJson(file: string, v: unknown): void {
  const f = path.join(responseDir(), file)
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.tmp.${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 })
  fs.renameSync(tmp, f)
}

export { canonical }
