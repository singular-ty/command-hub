/**
 * SHDL · C³-L optical channel (λ-tier, spec §14/§16/§18/§21) — ingest side of Kairos Forge's
 * Phase 9 PROPOSED interface (/workspace/phase9-photonic/controller_outline.py, STUB, unrun).
 *
 * Message (WhisperMesh-style envelope, spec §21):
 *   { type: "shdl.drift.detected" | "shdl.optical.sample", source: { nodeId }, timestamp, run_id,
 *     config_sha256, payload: { axis: "optical", lane: "lambda_tier", drift, calibrated,
 *     currentDrift, calibratedSpread, excess, detected, samples, optical: { rail, wavelength_nm,
 *     observed_nm, delta_nm, phase_deg, phase_est_deg, fringe_visibility, intensity_ratio } },
 *     payload_hash, fixture? }
 *
 * Rules (fail closed):
 *   • schema-checked; payload_hash must equal sha256 of the canonical payload JSON
 *     (sorted keys; compact or Python-json.dumps-style separators accepted);
 *   • C³-L RE-DERIVES excess = max(0, currentDrift − calibratedSpread) and detected = excess > margin
 *     (SHDL_OPTICAL_MARGIN, default 0.10); the sender's `detected` is kept only for comparison;
 *   • messages with `fixture: true` are test fixtures: rejected unless the C³-L instance was built
 *     with acceptFixtures (tests only) and always labelled source "fixture", never "measured";
 *   • until a valid non-fixture message arrives the optical source is "not_measured".
 * Nothing here talks to hardware. The physical λ-tier prototype is DESIGNED (Phase 9), not built.
 *
 * Author: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"

export const OPTICAL_LANE = "lambda_tier"

export type OpticalBlock = {
  rail: string
  wavelength_nm: number
  observed_nm: number
  delta_nm: number
  phase_deg: number
  phase_est_deg: number
  fringe_visibility: number
  intensity_ratio: Record<string, number>
}

export type OpticalPayload = {
  axis: "optical"
  lane: string
  drift: number
  calibrated: boolean
  currentDrift: number | null
  calibratedSpread: number | null
  excess: number | null
  detected: boolean
  samples: number
  optical: OpticalBlock
}

export type OpticalMessage = {
  type: "shdl.drift.detected" | "shdl.optical.sample"
  source: { nodeId: string }
  timestamp: string
  run_id: string
  config_sha256: string
  payload: OpticalPayload
  payload_hash: string
  fixture?: boolean
}

export type OpticalSource = "not_measured" | "measured" | "fixture"

export type OpticalObservation = {
  lane: string
  source: OpticalSource
  drift: number
  calibrated: boolean
  currentDrift: number | null
  calibratedSpread: number | null
  excess: number | null
  detected: boolean
  senderDetected: boolean
  samples: number
  optical: OpticalBlock
  envelope: { type: OpticalMessage["type"]; nodeId: string; timestamp: string; run_id: string; config_sha256: string; payload_hash: string; hashMethod: string }
  receivedAtMs: number
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x)
const isNumOrNull = (x: unknown) => x === null || isNum(x)

/** Canonical JSON: recursively sorted keys. sep "compact" = JS default; "python" = json.dumps(sort_keys=True). */
export function canonicalJson(v: unknown, sep: "compact" | "python" = "compact"): string {
  const [item, kv] = sep === "python" ? [", ", ": "] : [",", ":"]
  const enc = (x: unknown): string => {
    if (x === null || typeof x !== "object") return JSON.stringify(x) ?? "null"
    if (Array.isArray(x)) return `[${x.map(enc).join(item)}]`
    const o = x as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}${kv}${enc(o[k])}`)
      .join(item)}}`
  }
  return enc(v)
}

export function payloadHash(p: unknown, sep: "compact" | "python" = "compact"): string {
  return crypto.createHash("sha256").update(canonicalJson(p, sep)).digest("hex")
}

/** Schema + hash validation. Returns the list of problems (empty = valid) and the hash method that matched. */
export function validateOpticalMessage(m: unknown): { ok: boolean; errors: string[]; hashMethod: string | null } {
  const e: string[] = []
  const msg = m as Partial<OpticalMessage> | null
  if (!msg || typeof msg !== "object") return { ok: false, errors: ["not_object"], hashMethod: null }
  if (msg.type !== "shdl.drift.detected" && msg.type !== "shdl.optical.sample") e.push("type")
  if (!msg.source || typeof msg.source.nodeId !== "string" || !msg.source.nodeId) e.push("source.nodeId")
  if (typeof msg.timestamp !== "string" || Number.isNaN(Date.parse(msg.timestamp))) e.push("timestamp")
  if (typeof msg.run_id !== "string" || !msg.run_id) e.push("run_id")
  if (typeof msg.config_sha256 !== "string" || !/^[0-9a-f]{64}$/.test(msg.config_sha256)) e.push("config_sha256")
  const p = msg.payload as Partial<OpticalPayload> | undefined
  if (!p || typeof p !== "object") e.push("payload")
  else {
    if (p.axis !== "optical") e.push("payload.axis")
    if (p.lane !== OPTICAL_LANE) e.push("payload.lane")
    if (!isNum(p.drift) || p.drift < 0 || p.drift > 1) e.push("payload.drift")
    if (typeof p.calibrated !== "boolean") e.push("payload.calibrated")
    if (!isNumOrNull(p.currentDrift)) e.push("payload.currentDrift")
    if (!isNumOrNull(p.calibratedSpread)) e.push("payload.calibratedSpread")
    if (!isNumOrNull(p.excess)) e.push("payload.excess")
    if (typeof p.detected !== "boolean") e.push("payload.detected")
    if (!Number.isInteger(p.samples) || (p.samples as number) < 0) e.push("payload.samples")
    const o = p.optical as Partial<OpticalBlock> | undefined
    if (!o || typeof o !== "object") e.push("payload.optical")
    else {
      if (typeof o.rail !== "string") e.push("optical.rail")
      for (const k of ["wavelength_nm", "observed_nm", "delta_nm", "phase_deg", "phase_est_deg", "fringe_visibility"] as const) if (!isNum(o[k])) e.push(`optical.${k}`)
      if (isNum(o.fringe_visibility) && (o.fringe_visibility < 0 || o.fringe_visibility > 1)) e.push("optical.fringe_visibility_range")
      if (!o.intensity_ratio || typeof o.intensity_ratio !== "object" || !Object.values(o.intensity_ratio).every(isNum)) e.push("optical.intensity_ratio")
      if (isNum(o.observed_nm) && isNum(o.wavelength_nm) && isNum(o.delta_nm) && Math.abs(o.observed_nm - o.wavelength_nm - o.delta_nm) > 0.002) e.push("optical.delta_nm_inconsistent")
    }
  }
  let hashMethod: string | null = null
  if (typeof msg.payload_hash !== "string") e.push("payload_hash")
  else if (p && typeof p === "object") {
    if (payloadHash(p, "compact") === msg.payload_hash) hashMethod = "sha256:canonical-compact"
    else if (payloadHash(p, "python") === msg.payload_hash) hashMethod = "sha256:canonical-python-json"
    else e.push("payload_hash_mismatch")
  }
  if (msg.fixture != null && typeof msg.fixture !== "boolean") e.push("fixture")
  return { ok: e.length === 0, errors: e, hashMethod }
}
