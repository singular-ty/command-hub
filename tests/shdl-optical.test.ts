/**
 * SHDL · C³-L optical channel (λ-tier ingest). ALL optical inputs here are TEST FIXTURES —
 * illustrative values, not sensor data. No hardware exists yet (Phase 9 = DESIGNED).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { C3L } from "@/lib/shdl/constraint/c3-l"
import { payloadHash, validateOpticalMessage, type OpticalMessage } from "@/lib/shdl/constraint/optical"
import { FDCE } from "@/lib/shdl/drift/fdce"
import type { Ham6Reading } from "@/lib/shdl/alignment/ham6"

/** FIXTURE builder (labelled fixture:true). */
function fixture(over: { currentDrift?: number | null; calibratedSpread?: number | null; detected?: boolean; fixture?: boolean } = {}): OpticalMessage {
  const payload = {
    axis: "optical" as const,
    lane: "lambda_tier",
    drift: 0.31,
    calibrated: true,
    currentDrift: over.currentDrift === undefined ? 0.27 : over.currentDrift,
    calibratedSpread: over.calibratedSpread === undefined ? 0.08 : over.calibratedSpread,
    excess: 0.19,
    detected: over.detected ?? true,
    samples: 412,
    optical: { rail: "L1", wavelength_nm: 532, observed_nm: 532.6, delta_nm: 0.6, phase_deg: 90, phase_est_deg: 118, fringe_visibility: 0.71, intensity_ratio: { L1: 0.92, L2: 0.03, L3: 0.03, L4: 0.02 } },
  }
  return {
    type: "shdl.drift.detected",
    source: { nodeId: "LAMBDA-BB-01" },
    timestamp: "2026-11-15T02:40:00.000-05:00",
    run_id: "20261115T024000-0500",
    config_sha256: "a".repeat(64),
    payload,
    payload_hash: payloadHash(payload),
    fixture: over.fixture ?? true,
  }
}

describe("optical message validation", () => {
  it("accepts a well-formed FIXTURE message (compact canonical hash)", () => {
    expect(validateOpticalMessage(fixture())).toMatchObject({ ok: true, hashMethod: "sha256:canonical-compact" })
  })
  it("accepts the Python json.dumps(sort_keys=True) hash form (FIXTURE file)", () => {
    const f = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests/fixtures/shdl-optical-drift.FIXTURE.json"), "utf8"))
    expect(validateOpticalMessage(f)).toMatchObject({ ok: true, hashMethod: "sha256:canonical-python-json" })
  })
  it("rejects tampered payload, bad schema and inconsistent delta_nm", () => {
    const t = fixture()
    t.payload.optical.observed_nm = 533.9
    const v = validateOpticalMessage(t)
    expect(v.errors).toEqual(expect.arrayContaining(["payload_hash_mismatch", "optical.delta_nm_inconsistent"]))
    expect(validateOpticalMessage({ type: "shdl.drift.detected" }).ok).toBe(false)
  })
})

describe("C³-L optical ingest", () => {
  it("source is not_measured until a valid message arrives", () => {
    expect(new C3L().opticalState()).toMatchObject({ source: "not_measured", observation: null })
  })
  it("fixtures are rejected unless the instance opts in (tests only)", () => {
    const c = new C3L()
    expect(c.ingestOptical(fixture())).toMatchObject({ ok: false, errors: ["fixture_rejected"] })
    expect(c.opticalState().source).toBe("not_measured")
  })
  it("re-derives excess/detected with C³-L's margin, ignoring the sender's flag", () => {
    const c = new C3L({ acceptFixtures: true, opticalMargin: 0.1 })
    const quiet = c.ingestOptical(fixture({ currentDrift: 0.12, calibratedSpread: 0.08, detected: true }))
    expect(quiet.ok && quiet.observation).toMatchObject({ source: "fixture", excess: 0.04, detected: false, senderDetected: true })
    expect(c.driftingLanes()).toEqual([])
    const loud = c.ingestOptical(fixture({ currentDrift: 0.27, calibratedSpread: 0.08, detected: false }))
    expect(loud.ok && loud.observation).toMatchObject({ excess: 0.19, detected: true, senderDetected: false })
    expect(c.driftingLanes()).toEqual(["lambda_tier"])
    const unc = c.ingestOptical(fixture({ currentDrift: null }))
    expect(unc.ok && unc.observation.detected).toBe(false)
  })
  it("optical drift drives FDCE (isolate + recenter of lambda_tier) — FIXTURE input", () => {
    const c = new C3L({ acceptFixtures: true })
    let ev = 0
    const stable: Ham6Reading = { vector: [], axes: [], A: null, D: null, maxAxis: null, measuredAxes: 0, status: "NOT_MEASURED", thresholds: { t1: 0.15, t2: 0.35 }, atMs: 0 }
    const f = new FDCE({ readHam6: () => stable, driftingLanes: () => c.driftingLanes(), recenter: (l, r) => c.recenter(l, r), evidence: () => ev, recheckSamples: 1 })
    c.ingestOptical(fixture())
    expect(f.run()).toEqual(["DRIFT_DETECTED", "ISOLATE", "RELOAD_ANCHORS", "RECHECK"])
    expect(f.isolatedLanes()).toEqual(["lambda_tier"])
    expect(f.correctiveFor("lambda_tier")).toContain("calibration sweep")
    expect(c.opticalState().recenters).toBe(1)
    ev++
    expect(f.run()).toEqual(["RELEASE", "NORMAL"])
  })
})
