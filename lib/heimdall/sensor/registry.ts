/**
 * Heimdall sensor registry (security batch 2026-11-27, sensor architecture §5.3 G4).
 * One entry per sensor, never a fleet-shared key:
 *   alg "hmac-sha256"        → per-sensor secret (hex, >= 32 bytes) held by the hub
 *   alg "ecdsa-p256-sha256"  → hub holds only the PUBLIC key (TPM-backed private key on the sensor)
 * File: HEIMDALL_SENSOR_REGISTRY or local-data/heimdall/sensors.json (0600). Registration and
 * revocation go through scripts/security/register-sensor.mjs (owner, on the box).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "fs"
import path from "path"

export type SensorAlg = "hmac-sha256" | "ecdsa-p256-sha256"
export interface SensorEntry {
  sensor_id: string
  alg: SensorAlg
  secret_hex?: string
  public_key_pem?: string
  revoked?: boolean
  registered_at?: string
}

export const SENSOR_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/

export function registryPath(): string {
  return process.env.HEIMDALL_SENSOR_REGISTRY?.trim() || path.join(process.cwd(), "local-data", "heimdall", "sensors.json")
}

export function readRegistry(): SensorEntry[] {
  try {
    const raw = JSON.parse(fs.readFileSync(registryPath(), "utf8")) as { sensors?: SensorEntry[] }
    return Array.isArray(raw.sensors) ? raw.sensors.filter(validEntry) : []
  } catch {
    return []
  }
}

function validEntry(e: SensorEntry): boolean {
  if (!e || typeof e.sensor_id !== "string" || !SENSOR_ID_RE.test(e.sensor_id)) return false
  if (e.alg === "hmac-sha256") return typeof e.secret_hex === "string" && /^[0-9a-f]{64,}$/i.test(e.secret_hex)
  if (e.alg === "ecdsa-p256-sha256") return typeof e.public_key_pem === "string" && e.public_key_pem.includes("PUBLIC KEY")
  return false
}

export function getSensor(id: string): SensorEntry | null {
  return readRegistry().find((e) => e.sensor_id === id) ?? null
}

export function writeRegistry(entries: SensorEntry[]): void {
  const f = registryPath()
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.tmp.${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify({ sensors: entries }, null, 2) + "\n", { mode: 0o600 })
  fs.renameSync(tmp, f)
}
