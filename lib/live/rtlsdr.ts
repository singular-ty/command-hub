/**
 * Real RTL-SDR spectrum feed for /intelligence/sigint.
 *
 * Uses the rtl-sdr package tools on the hub host:
 *   rtl_test -t                         → is a receiver attached?
 *   rtl_power -f lo:hi:bin -i 1 -1 -    → one real power sweep, CSV on stdout
 * Peaks are bins that rise a fixed margin above the sweep's median noise floor.
 * No receiver / no tool → { receiver: "none" } with what is needed. Nothing is
 * simulated: no random spectrum, no canned "Encrypted payload" messages.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { runFile } from "./exec"

export interface SpectrumBin {
  hz: number
  db: number
}

export interface SpectrumPeak {
  hz: number
  db: number
  overFloorDb: number
}

export interface RtlSweep {
  ok: boolean
  receiver: "rtl-sdr" | "none"
  generatedAt: string
  range: { startHz: number; endHz: number; binHz: number }
  bins: SpectrumBin[]
  floorDb: number | null
  peaks: SpectrumPeak[]
  tool: { rtl_test: boolean; rtl_power: boolean }
  detail: string
  needed: string | null
  argv?: string[]
}

const FREQ_RE = /^(\d+(?:\.\d+)?)([kKmMgG]?)$/

export function parseFreq(v: string | null | undefined, fallbackHz: number): number {
  if (!v) return fallbackHz
  const m = v.trim().match(FREQ_RE)
  if (!m) return fallbackHz
  const mult = { "": 1, k: 1e3, K: 1e3, m: 1e6, M: 1e6, g: 1e9, G: 1e9 }[m[2] as "" | "k"] ?? 1
  return Math.round(Number(m[1]) * mult)
}

/** RTL2832U + R820T tuning range ≈ 24 MHz – 1.766 GHz. Clamp and bound the sweep size. */
export function clampRange(startHz: number, endHz: number, binHz: number) {
  const lo = Math.max(24e6, Math.min(startHz, endHz))
  let hi = Math.min(1.766e9, Math.max(startHz, endHz))
  if (hi - lo > 200e6) hi = lo + 200e6 // keep one sweep under ~30 s
  if (hi <= lo) hi = lo + 2e6
  const bin = Math.max(1e3, Math.min(binHz, 1e6))
  return { startHz: lo, endHz: hi, binHz: bin }
}

/**
 * Parse rtl_power CSV: date, time, hz_low, hz_high, hz_step, samples, dB, dB, ...
 * One line per hop; bins are hz_low + i*hz_step.
 */
export function parseRtlPowerCsv(csv: string): SpectrumBin[] {
  const bins: SpectrumBin[] = []
  for (const line of csv.split("\n")) {
    const cols = line.split(",").map((c) => c.trim())
    if (cols.length < 7) continue
    const low = Number(cols[2])
    const step = Number(cols[4])
    if (!Number.isFinite(low) || !Number.isFinite(step) || step <= 0) continue
    for (let i = 6; i < cols.length; i++) {
      const db = Number(cols[i])
      if (!Number.isFinite(db)) continue
      bins.push({ hz: Math.round(low + (i - 6) * step), db })
    }
  }
  bins.sort((a, b) => a.hz - b.hz)
  return bins
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/** Local maxima at least `marginDb` above the median floor. */
export function findPeaks(bins: SpectrumBin[], marginDb = 10, max = 25): { floorDb: number | null; peaks: SpectrumPeak[] } {
  const floorDb = median(bins.map((b) => b.db))
  if (floorDb === null) return { floorDb, peaks: [] }
  const peaks: SpectrumPeak[] = []
  for (let i = 0; i < bins.length; i++) {
    const b = bins[i]
    const over = b.db - floorDb
    if (over < marginDb) continue
    const left = bins[i - 1]?.db ?? -Infinity
    const right = bins[i + 1]?.db ?? -Infinity
    if (b.db >= left && b.db >= right) peaks.push({ hz: b.hz, db: b.db, overFloorDb: Number(over.toFixed(1)) })
  }
  peaks.sort((a, b) => b.overFloorDb - a.overFloorDb)
  return { floorDb: Number(floorDb.toFixed(1)), peaks: peaks.slice(0, max) }
}

/** Average bins into `n` display buckets (real data, just downsampled). */
export function downsample(bins: SpectrumBin[], n: number): Array<SpectrumBin | null> {
  if (!bins.length) return new Array(n).fill(null)
  const out: Array<SpectrumBin | null> = []
  const per = bins.length / n
  for (let i = 0; i < n; i++) {
    const slice = bins.slice(Math.floor(i * per), Math.max(Math.floor((i + 1) * per), Math.floor(i * per) + 1))
    if (!slice.length) {
      out.push(null)
      continue
    }
    out.push({
      hz: slice[Math.floor(slice.length / 2)].hz,
      db: Number((slice.reduce((a, b) => a + b.db, 0) / slice.length).toFixed(2)),
    })
  }
  return out
}

const NEEDED =
  "Attach an RTL-SDR (RTL2832U) USB receiver to the hub host and install the rtl-sdr tools (apt install rtl-sdr) so rtl_test and rtl_power are on PATH."

export async function rtlSweep(opts: { start?: string | null; end?: string | null; bin?: string | null } = {}): Promise<RtlSweep> {
  const range = clampRange(parseFreq(opts.start, 88e6), parseFreq(opts.end, 108e6), parseFreq(opts.bin, 50e3))
  const base = { generatedAt: new Date().toISOString(), range, bins: [], floorDb: null, peaks: [] }
  const test = await runFile("rtl_test", ["-t"], { timeoutMs: 5000, maxOut: 8000 })
  const testOut = `${test.stdout}\n${test.stderr}`
  const testInstalled = !(test.error || "").includes("not installed")
  const found = /Found\s+([1-9]\d*)\s+device/i.test(testOut)
  if (!testInstalled || !found) {
    const power = await runFile("rtl_power", ["-h"], { timeoutMs: 3000, maxOut: 2000 })
    const powerInstalled = !(power.error || "").includes("not installed")
    return {
      ok: true,
      receiver: "none",
      ...base,
      tool: { rtl_test: testInstalled, rtl_power: powerInstalled },
      detail: !testInstalled
        ? "rtl_test is not installed on this host — no receiver can be queried."
        : `rtl_test found no device: ${(testOut.match(/No supported devices found|Found 0 device\(s\)/i) || [testOut.trim().slice(0, 200)])[0]}`,
      needed: NEEDED,
    }
  }
  const spec = `${range.startHz}:${range.endHz}:${range.binHz}`
  const sweep = await runFile("rtl_power", ["-f", spec, "-i", "1", "-1", "-"], { timeoutMs: 45_000, maxOut: 4_000_000 })
  const bins = parseRtlPowerCsv(sweep.stdout)
  if (!bins.length) {
    return {
      ok: false,
      receiver: "rtl-sdr",
      ...base,
      tool: { rtl_test: true, rtl_power: !(sweep.error || "").includes("not installed") },
      detail: `rtl_power produced no bins: ${(sweep.error || sweep.stderr || "").slice(0, 300)}`,
      needed: null,
      argv: sweep.argv,
    }
  }
  const { floorDb, peaks } = findPeaks(bins)
  return {
    ok: true,
    receiver: "rtl-sdr",
    generatedAt: new Date().toISOString(),
    range,
    bins,
    floorDb,
    peaks,
    tool: { rtl_test: true, rtl_power: true },
    detail: `rtl_power sweep: ${bins.length} bins in ${sweep.durationMs} ms`,
    needed: null,
    argv: sweep.argv,
  }
}
