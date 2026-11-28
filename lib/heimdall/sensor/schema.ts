/**
 * Strict schema for heimdall.sensor.v1 events (sensor architecture §5.4).
 * Unknown top-level fields are rejected (not stored). attrs is a flat map of short scalars.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
export const SENSOR_SOURCES = ["sysmon", "etw:kernel-process", "etw:dns-client", "powershell", "wmi-activity", "defender", "security", "system", "codeintegrity", "self", "auditd", "procfs"] as const
export const SENSOR_CATEGORIES = ["tamper", "evasion", "execution", "persistence", "network", "credential", "integrity", "heartbeat"] as const
export const SEVERITIES = ["info", "low", "medium", "high", "critical"] as const
export type Severity = (typeof SEVERITIES)[number]

export interface SensorTarget {
  type: "process" | "file" | "network"
  pid?: number
  start_time?: string
  image?: string
  image_sha256?: string
  path?: string
  parent_image?: string
  dst?: string
}

export interface SensorEvent {
  schema: "heimdall.sensor.v1"
  sensor_id: string
  boot_id: string
  seq: number
  ts: string
  host: string
  source: (typeof SENSOR_SOURCES)[number]
  /** distinct independent sources that corroborate this alert within the 60 s window */
  sources?: string[]
  event_id?: number
  record_id?: number
  severity: Severity
  category: (typeof SENSOR_CATEGORIES)[number]
  summary: string
  attrs?: Record<string, string | number | boolean>
  target?: SensorTarget
  known_bad?: boolean
  tamper?: boolean
  rule_id?: string
  deterministic?: boolean
  requested_action?: "suspend_process" | "quarantine_artifact" | "isolate_network"
  blocked?: boolean
  confidence?: number
  /** set on acknowledgements from a contain executor (attrs.action_result = applied|failed) */
  action_id?: string
}

const TOP = new Set(["schema", "sensor_id", "boot_id", "seq", "ts", "host", "source", "sources", "event_id", "record_id", "severity", "category", "summary", "attrs", "target", "known_bad", "tamper", "rule_id", "deterministic", "requested_action", "blocked", "confidence", "action_id"])
const TARGET = new Set(["type", "pid", "start_time", "image", "image_sha256", "path", "parent_image", "dst"])

const isStr = (v: unknown, max: number) => typeof v === "string" && v.length <= max
const optStr = (v: unknown, max: number) => v === undefined || isStr(v, max)

export function parseSensorEvent(raw: unknown): { ok: true; event: SensorEvent } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "not_object" }
  const e = raw as Record<string, unknown>
  for (const k of Object.keys(e)) if (!TOP.has(k)) return { ok: false, error: `unknown_field:${k}` }
  if (e.schema !== "heimdall.sensor.v1") return { ok: false, error: "bad_schema" }
  if (!isStr(e.sensor_id, 64) || !isStr(e.boot_id, 64) || !isStr(e.host, 128) || !isStr(e.ts, 40)) return { ok: false, error: "bad_identity_fields" }
  if (typeof e.seq !== "number" || !Number.isInteger(e.seq) || e.seq < 0) return { ok: false, error: "bad_seq" }
  if (!(SENSOR_SOURCES as readonly string[]).includes(e.source as string)) return { ok: false, error: "bad_source" }
  if (!(SEVERITIES as readonly string[]).includes(e.severity as string)) return { ok: false, error: "bad_severity" }
  if (!(SENSOR_CATEGORIES as readonly string[]).includes(e.category as string)) return { ok: false, error: "bad_category" }
  if (!isStr(e.summary, 400)) return { ok: false, error: "bad_summary" }
  if (e.sources !== undefined && (!Array.isArray(e.sources) || e.sources.length > 16 || !e.sources.every((s) => (SENSOR_SOURCES as readonly string[]).includes(s as string)))) return { ok: false, error: "bad_sources" }
  if (e.confidence !== undefined && (typeof e.confidence !== "number" || e.confidence < 0 || e.confidence > 100)) return { ok: false, error: "bad_confidence" }
  for (const b of ["known_bad", "tamper", "deterministic", "blocked"]) if (e[b] !== undefined && typeof e[b] !== "boolean") return { ok: false, error: `bad_${b}` }
  if (e.action_id !== undefined && !(typeof e.action_id === "string" && /^act_[0-9a-f-]{36}$/.test(e.action_id))) return { ok: false, error: "bad_action_id" }
  if (!optStr(e.rule_id, 80)) return { ok: false, error: "bad_rule_id" }
  if (e.requested_action !== undefined && !["suspend_process", "quarantine_artifact", "isolate_network"].includes(e.requested_action as string)) return { ok: false, error: "bad_requested_action" }
  if (e.attrs !== undefined) {
    if (!e.attrs || typeof e.attrs !== "object" || Array.isArray(e.attrs)) return { ok: false, error: "bad_attrs" }
    const a = e.attrs as Record<string, unknown>
    if (Object.keys(a).length > 32) return { ok: false, error: "bad_attrs" }
    for (const [k, v] of Object.entries(a)) {
      if (k.length > 64 || !(typeof v === "number" || typeof v === "boolean" || isStr(v, 512))) return { ok: false, error: "bad_attrs" }
    }
  }
  if (e.target !== undefined) {
    if (!e.target || typeof e.target !== "object" || Array.isArray(e.target)) return { ok: false, error: "bad_target" }
    const t = e.target as Record<string, unknown>
    for (const k of Object.keys(t)) if (!TARGET.has(k)) return { ok: false, error: `unknown_target_field:${k}` }
    if (!["process", "file", "network"].includes(t.type as string)) return { ok: false, error: "bad_target_type" }
    if (t.pid !== undefined && (typeof t.pid !== "number" || !Number.isInteger(t.pid) || t.pid <= 0)) return { ok: false, error: "bad_target_pid" }
    for (const k of ["start_time", "image", "path", "parent_image", "dst"]) if (!optStr(t[k], 1024)) return { ok: false, error: `bad_target_${k}` }
    if (t.image_sha256 !== undefined && !(typeof t.image_sha256 === "string" && /^[0-9a-f]{64}$/i.test(t.image_sha256))) return { ok: false, error: "bad_target_sha256" }
  }
  return { ok: true, event: e as unknown as SensorEvent }
}
