/**
 * Sensor ingest pipeline: signature → schema → identity binding → signed store → IDS ring →
 * sensor-response lane. Returns { status, body } for the route.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { appendAudit } from "@/lib/security/audit-log"
import { recordFailedApiAuth, recordIdsThreat } from "@/lib/security/ids-status"
import { parseSensorEvent, type SensorEvent } from "./schema"
import { verifySensorRequest } from "./verify"

export type IngestHook = (event: SensorEvent, ref: { seq: number; hash: string }) => Promise<Record<string, unknown> | null>
let responseHook: IngestHook | null = null
/** The sensor-response lane registers itself here (keeps this module free of executor imports). */
export function setSensorResponseHook(h: IngestHook | null): void {
  responseHook = h
}

export async function requireSensorSignature(req: Request, raw: string, now = Date.now()): Promise<{ status: number; body: Record<string, unknown> }> {
  const v = verifySensorRequest(req, raw, now)
  if (!v.ok) {
    recordFailedApiAuth(`sensor:${v.error}`)
    recordIdsThreat({ severity: v.error === "rate_limited" ? "medium" : "high", source: "sensor-ingest", message: `Rejected sensor message: ${v.error}`, blocked: true })
    return { status: v.status, body: { ok: false, error: v.error } }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 400, body: { ok: false, error: "bad_json" } }
  }
  const p = parseSensorEvent(parsed)
  if (!p.ok) return { status: 400, body: { ok: false, error: p.error } }
  const e = p.event
  // The signed headers are authoritative: the body must agree with them.
  if (e.sensor_id !== v.sensor.sensor_id || e.boot_id !== v.boot || e.seq !== v.seq) {
    return { status: 400, body: { ok: false, error: "body_header_identity_mismatch" } }
  }
  const rec = appendAudit("sensor-events", e.category === "heartbeat" ? "heartbeat" : "event", { ...e, received_drops: v.drops } as unknown as Record<string, unknown>)
  if (e.category !== "heartbeat") {
    recordIdsThreat({
      severity: e.severity,
      source: `heimdall-sensor:${e.source}/${e.category}`.slice(0, 80),
      message: e.summary.slice(0, 400),
      blocked: Boolean(e.blocked),
    })
  }
  let response: Record<string, unknown> | null = null
  if (responseHook) {
    try {
      response = await responseHook(e, { seq: rec.seq, hash: rec.hash })
    } catch (err) {
      response = { ok: false, error: `response_lane_error: ${err instanceof Error ? err.message : String(err)}` }
    }
  }
  return { status: 200, body: { ok: true, stored: { seq: rec.seq, hash: rec.hash }, drops: v.drops, response } }
}
