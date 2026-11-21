import { describe, it, expect } from "vitest"
import { parseRtlPowerCsv, findPeaks, parseFreq, clampRange, downsample, rtlSweep } from "@/lib/live/rtlsdr"

// FIXTURE: two lines in rtl_power's documented CSV layout (format test only, not presented as data).
const FIXTURE_CSV = [
  "2026-11-15, 03:00:00, 88000000, 88250000, 50000.00, 100, -40.1, -39.8, -12.0, -40.3, -40.0",
  "2026-11-15, 03:00:00, 88250000, 88500000, 50000.00, 100, -40.2, -40.0, -39.9, -25.5, -40.1",
].join("\n")

describe("rtl-sdr spectrum feed", () => {
  it("parses rtl_power CSV into ordered bins", () => {
    const bins = parseRtlPowerCsv(FIXTURE_CSV)
    expect(bins.length).toBe(10)
    expect(bins[0]).toEqual({ hz: 88000000, db: -40.1 })
    expect(bins[2]).toEqual({ hz: 88100000, db: -12.0 })
  })

  it("finds peaks above the median noise floor", () => {
    const { floorDb, peaks } = findPeaks(parseRtlPowerCsv(FIXTURE_CSV), 10)
    expect(floorDb).toBeCloseTo(-40.05, 1)
    expect(peaks.map((p) => p.hz)).toEqual([88100000, 88400000])
  })

  it("validates and clamps frequency input", () => {
    expect(parseFreq("433.92M", 0)).toBe(433920000)
    expect(parseFreq("rm -rf", 5)).toBe(5)
    const r = clampRange(1e6, 3e9, 5e6)
    expect(r.startHz).toBe(24e6)
    expect(r.endHz - r.startHz).toBeLessThanOrEqual(200e6)
    expect(r.binHz).toBe(1e6)
  })

  it("downsample of no data is all-null (empty state), not zeros", () => {
    expect(downsample([], 5)).toEqual([null, null, null, null, null])
  })

  it("on this host (no receiver) reports receiver:none with what is needed", async () => {
    const s = await rtlSweep()
    if (s.receiver === "rtl-sdr") return // a real dongle is attached — nothing to assert about absence
    expect(s.ok).toBe(true)
    expect(s.bins).toEqual([])
    expect(s.peaks).toEqual([])
    expect(s.needed).toMatch(/RTL-SDR/)
  }, 20000)
})
