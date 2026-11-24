/**
 * SHDL · Spectral Check (spec §16) → C³-L λ-tier drift message (spec §18/§21; Phase 9 interface).
 *
 * Expected rail vs observed peak → accepted / drift. `toOpticalMessage` builds the exact envelope C³-L's
 * `ingestOptical` validates (lib/shdl/constraint/optical.ts), so a Spectral Check result can feed FDCE.
 *
 * HONESTY RULE: readings from this repo's simulator are labelled `origin: "simulated"` and ALWAYS emitted
 * with `fixture: true`, so C³-L rejects them by default and, in tests, labels them "fixture" — never
 * "measured". Only `origin: "sensor"` (a real spectrometer on the Phase 9 rig, not built yet) omits it.
 *
 * Drift units: |Δλ| expressed in multiples of the rail tolerance ("tol units"). `drift` = min(1, |Δλ|/tol).
 *
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { OPTICAL_LANE, payloadHash, type OpticalMessage, type OpticalPayload } from "../constraint/optical"
import type { LambdaRail } from "./lambda-rails"

export type SpectralStatus = "accepted" | "drift"
export type SpectralCheckResult = { rail: string; expectedNm: number; observedNm: number; deltaNm: number; tolNm: number; status: SpectralStatus; tolUnits: number }

export function spectralCheck(rail: LambdaRail, observedNm: number): SpectralCheckResult {
  if (!Number.isFinite(observedNm)) throw new Error("observed wavelength must be finite")
  const deltaNm = round6(observedNm - rail.nominalNm)
  const tolUnits = Math.abs(deltaNm) / rail.tolNm
  return { rail: rail.id, expectedNm: rail.nominalNm, observedNm, deltaNm, tolNm: rail.tolNm, status: Math.abs(deltaNm) <= rail.tolNm ? "accepted" : "drift", tolUnits }
}

export type OpticalMessageInput = {
  check: SpectralCheckResult
  origin: "simulated" | "sensor"
  nodeId: string
  runId: string
  configSha256: string
  /** Calibrated spread in tol units from a calibration sweep; null = not calibrated (C³-L then won't flag drift). */
  calibratedSpread: number | null
  samples: number
  phaseDeg?: number
  phaseEstDeg?: number
  fringeVisibility?: number
  intensityRatio?: Record<string, number>
  timestamp?: string
}

export function toOpticalMessage(i: OpticalMessageInput): OpticalMessage {
  const calibrated = i.calibratedSpread != null
  const currentDrift = round6(i.check.tolUnits)
  const excess = calibrated ? round6(Math.max(0, currentDrift - (i.calibratedSpread as number))) : null
  const payload: OpticalPayload = {
    axis: "optical",
    lane: OPTICAL_LANE,
    drift: round6(Math.min(1, i.check.tolUnits)),
    calibrated,
    currentDrift,
    calibratedSpread: i.calibratedSpread,
    excess,
    detected: i.check.status === "drift",
    samples: i.samples,
    optical: {
      rail: i.check.rail,
      wavelength_nm: i.check.expectedNm,
      observed_nm: i.check.observedNm,
      delta_nm: i.check.deltaNm,
      phase_deg: i.phaseDeg ?? 0,
      phase_est_deg: i.phaseEstDeg ?? i.phaseDeg ?? 0,
      fringe_visibility: i.fringeVisibility ?? 0,
      intensity_ratio: i.intensityRatio ?? { [i.check.rail]: 1 },
    },
  }
  const msg: OpticalMessage = {
    type: i.check.status === "drift" ? "shdl.drift.detected" : "shdl.optical.sample",
    source: { nodeId: i.nodeId },
    timestamp: i.timestamp ?? new Date().toISOString(),
    run_id: i.runId,
    config_sha256: i.configSha256,
    payload,
    payload_hash: payloadHash(payload),
  }
  if (i.origin !== "sensor") msg.fixture = true
  return msg
}

function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6
}
