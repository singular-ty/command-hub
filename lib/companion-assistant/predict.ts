/**
 * Companion Assistant — prediction engine (pure math, no I/O).
 *
 * 1) Rhythm: Fourier analysis of the user's activity timing.
 *    - hourly count series between first and last event → mean-removed DFT →
 *      power spectrum → dominant periods (hours) and share of power.
 *    - 24-bin hour-of-day histogram → low-order harmonic reconstruction →
 *      peak local hour and the top upcoming hours.
 * 2) Sequence: variable-order Markov model (order 2 → 1 → 0 backoff) over
 *    normalized request keys → likely next request with probability + support.
 *    Accuracy is measured by online next-step evaluation (predict i from 0..i-1).
 *
 * Every number returned is computed here from the events passed in. When there
 * is not enough data the result says so (status "insufficient_data") instead
 * of returning a number.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const HOUR_MS = 3_600_000
export const MIN_EVENTS_SPECTRUM = 20
export const MIN_SPAN_HOURS_SPECTRUM = 48
export const MIN_EVENTS_DAILY = 10
export const MIN_KEYS_SEQUENCE = 10
export const MAX_BINS = 24 * 120 // cap the series at 120 days

export interface SpectrumBin {
  k: number
  periodHours: number
  power: number
}

/** Discrete Fourier transform power |X_k|^2 for k = 0..floor(N/2). Direct O(N^2). */
export function dftPower(x: number[]): SpectrumBin[] {
  const n = x.length
  const out: SpectrumBin[] = []
  for (let k = 0; k <= Math.floor(n / 2); k++) {
    let re = 0
    let im = 0
    for (let t = 0; t < n; t++) {
      const a = (2 * Math.PI * k * t) / n
      re += x[t] * Math.cos(a)
      im -= x[t] * Math.sin(a)
    }
    out.push({ k, periodHours: k === 0 ? Infinity : n / k, power: re * re + im * im })
  }
  return out
}

/** Complex DFT coefficient k (re, im) of x. */
export function dftCoefficient(x: number[], k: number): { re: number; im: number } {
  const n = x.length
  let re = 0
  let im = 0
  for (let t = 0; t < n; t++) {
    const a = (2 * Math.PI * k * t) / n
    re += x[t] * Math.cos(a)
    im -= x[t] * Math.sin(a)
  }
  return { re, im }
}

export function hourlySeries(timestamps: number[]): { start: number; counts: number[] } {
  if (!timestamps.length) return { start: 0, counts: [] }
  const sorted = [...timestamps].sort((a, b) => a - b)
  const last = Math.floor(sorted[sorted.length - 1] / HOUR_MS)
  const first = Math.max(Math.floor(sorted[0] / HOUR_MS), last - MAX_BINS + 1)
  const counts = new Array(last - first + 1).fill(0)
  for (const t of sorted) {
    const h = Math.floor(t / HOUR_MS)
    if (h >= first) counts[h - first]++
  }
  return { start: first * HOUR_MS, counts }
}

export function localHour(ts: number, tzOffsetMinutes: number): number {
  // tzOffsetMinutes follows Date#getTimezoneOffset (minutes to ADD to local to get UTC; ET winter = 300)
  const local = ts - tzOffsetMinutes * 60_000
  return ((Math.floor(local / HOUR_MS) % 24) + 24) % 24
}

export type Insufficient = { status: "insufficient_data"; have: Record<string, number>; need: Record<string, number> }

export interface RhythmResult {
  status: "ok"
  events: number
  spanHours: number
  bins: number
  /** top spectral peaks by power (k ≥ 1) */
  peaks: Array<{ periodHours: number; power: number; share: number }>
  /** share of non-DC power in the 24 h-periodic component (24 h fundamental + exact harmonics) */
  dailyShare: number
  /** share of non-DC power within ±10% of the 168 h fundamental (null when span < 2 weeks) */
  weeklyShare: number | null
}

export function analyzeRhythm(timestamps: number[]): RhythmResult | Insufficient {
  const events = timestamps.length
  const { counts } = hourlySeries(timestamps)
  const spanHours = counts.length
  if (events < MIN_EVENTS_SPECTRUM || spanHours < MIN_SPAN_HOURS_SPECTRUM) {
    return {
      status: "insufficient_data",
      have: { events, spanHours },
      need: { events: MIN_EVENTS_SPECTRUM, spanHours: MIN_SPAN_HOURS_SPECTRUM },
    }
  }
  // trim to whole days (drop the oldest partial day) so 24 h harmonics land exactly on DFT bins
  const whole = counts.slice(counts.length % 24)
  const mean = whole.reduce((a, b) => a + b, 0) / whole.length
  const spec = dftPower(whole.map((c) => c - mean)).filter((b) => b.k >= 1)
  const total = spec.reduce((a, b) => a + b.power, 0) || 1
  const days = whole.length / 24
  // power of the 24 h-periodic component = bins k that are multiples of the number of days
  const dailyHarm = spec.filter((b) => b.k % days === 0).reduce((a, b) => a + b.power, 0) / total
  const near = (p: number) => spec.filter((b) => Math.abs(b.periodHours - p) <= p * 0.1).reduce((a, b) => a + b.power, 0) / total
  const peaks = [...spec]
    .sort((a, b) => b.power - a.power)
    .slice(0, 3)
    .map((b) => ({ periodHours: round(b.periodHours, 2), power: round(b.power, 4), share: round(b.power / total, 4) }))
  return {
    status: "ok",
    events,
    spanHours,
    bins: whole.length,
    peaks,
    dailyShare: round(dailyHarm, 4),
    weeklyShare: spanHours >= 336 ? round(near(168), 4) : null,
  }
}

export interface DailyResult {
  status: "ok"
  events: number
  /** measured counts per local hour 0..23 */
  histogram: number[]
  /** hour (0..23, fractional) where the fundamental 24 h harmonic peaks */
  peakHour: number
  /** amplitude of the 24 h harmonic relative to the mean (0 = flat, ≥1 = strongly concentrated) */
  dailyAmplitude: number
  /** the 3 local hours with the highest reconstructed intensity (harmonics 0..3) */
  topHours: number[]
  /** next local peak (above mean) of the reconstructed daily curve at/after `now` (local hour) */
  nextLikelyHour: number
}

export function analyzeDaily(timestamps: number[], tzOffsetMinutes: number, now: number = Date.now()): DailyResult | Insufficient {
  const events = timestamps.length
  if (events < MIN_EVENTS_DAILY) {
    return { status: "insufficient_data", have: { events }, need: { events: MIN_EVENTS_DAILY } }
  }
  const hist = new Array(24).fill(0)
  for (const t of timestamps) hist[localHour(t, tzOffsetMinutes)]++
  const n = 24
  const mean = events / n
  const c1 = dftCoefficient(hist, 1)
  const phase = Math.atan2(c1.im, c1.re)
  // x_t ≈ mean + (2/N)|X1| cos(2πt/N + phase) → peak where 2πt/N + phase = 0
  const peakHour = round((((-phase * n) / (2 * Math.PI)) % n + n) % n, 2)
  const amp1 = (2 / n) * Math.hypot(c1.re, c1.im)
  const coeffs = [1, 2, 3].map((k) => dftCoefficient(hist, k))
  const recon = Array.from({ length: n }, (_, t) => {
    let v = mean
    coeffs.forEach((c, i) => {
      const k = i + 1
      const a = (2 * Math.PI * k * t) / n
      v += (2 / n) * (c.re * Math.cos(a) - c.im * Math.sin(a))
    })
    return v
  })
  const topHours = recon
    .map((v, h) => ({ v, h }))
    .sort((a, b) => b.v - a.v || a.h - b.h)
    .slice(0, 3)
    .map((x) => x.h)
  const nowH = localHour(now, tzOffsetMinutes)
  // next significant local maximum of the reconstructed curve (≥ halfway between mean and the peak), searching forward from now
  const peakV = Math.max(...recon)
  let nextLikelyHour = topHours[0]
  for (let i = 0; i < n; i++) {
    const h = (nowH + i) % n
    const v = recon[h]
    if (v >= mean + 0.5 * (peakV - mean) && v > mean && v >= recon[(h + n - 1) % n] && v >= recon[(h + 1) % n]) {
      nextLikelyHour = h
      break
    }
  }
  return {
    status: "ok",
    events,
    histogram: hist,
    peakHour,
    dailyAmplitude: round(mean > 0 ? amp1 / mean : 0, 4),
    topHours,
    nextLikelyHour,
  }
}

/** Variable-order Markov model over request keys. */
export class SequenceModel {
  readonly order: number
  private uni = new Map<string, number>()
  private ctx = new Map<string, Map<string, number>>() // "o|k1|k2" → next → count
  private total = 0

  constructor(order = 2) {
    this.order = Math.max(1, Math.min(3, order))
  }

  static fit(keys: string[], order = 2): SequenceModel {
    const m = new SequenceModel(order)
    for (let i = 0; i < keys.length; i++) m.observe(keys.slice(Math.max(0, i - m.order), i), keys[i])
    return m
  }

  observe(history: string[], next: string): void {
    this.uni.set(next, (this.uni.get(next) ?? 0) + 1)
    this.total++
    for (let o = 1; o <= this.order; o++) {
      if (history.length < o) break
      const key = `${o}|${history.slice(-o).join("\u0001")}`
      const row = this.ctx.get(key) ?? new Map<string, number>()
      row.set(next, (row.get(next) ?? 0) + 1)
      this.ctx.set(key, row)
    }
  }

  /** Top-k predictions using the longest context seen at least once (backoff). */
  predict(history: string[], k = 3): { order: number; support: number; predictions: Array<{ key: string; p: number; count: number }> } {
    for (let o = Math.min(this.order, history.length); o >= 1; o--) {
      const row = this.ctx.get(`${o}|${history.slice(-o).join("\u0001")}`)
      if (row && row.size) return { order: o, ...rank(row, k) }
    }
    if (!this.total) return { order: 0, support: 0, predictions: [] }
    return { order: 0, ...rank(this.uni, k) }
  }
}

function rank(row: Map<string, number>, k: number): { support: number; predictions: Array<{ key: string; p: number; count: number }> } {
  let support = 0
  for (const v of row.values()) support += v
  const predictions = [...row.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, k)
    .map(([key, count]) => ({ key, p: round(count / support, 4), count }))
  return { support, predictions }
}

export interface SequenceResult {
  status: "ok"
  keys: number
  distinct: number
  next: { order: number; support: number; predictions: Array<{ key: string; p: number; count: number }> }
  /** online evaluation: predict step i from steps 0..i-1 */
  evaluation: { evaluated: number; top1Accuracy: number; top3Accuracy: number; baselineTop1Accuracy: number }
}

export function analyzeSequence(keys: string[], order = 2): SequenceResult | Insufficient {
  if (keys.length < MIN_KEYS_SEQUENCE) {
    return { status: "insufficient_data", have: { keys: keys.length }, need: { keys: MIN_KEYS_SEQUENCE } }
  }
  const m = new SequenceModel(order)
  const freq = new Map<string, number>()
  let evaluated = 0
  let top1 = 0
  let top3 = 0
  let base = 0
  for (let i = 0; i < keys.length; i++) {
    const hist = keys.slice(Math.max(0, i - m.order), i)
    if (i > 0) {
      const p = m.predict(hist, 3).predictions.map((x) => x.key)
      evaluated++
      if (p[0] === keys[i]) top1++
      if (p.includes(keys[i])) top3++
      const mostFreq = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
      if (mostFreq === keys[i]) base++
    }
    m.observe(hist, keys[i])
    freq.set(keys[i], (freq.get(keys[i]) ?? 0) + 1)
  }
  return {
    status: "ok",
    keys: keys.length,
    distinct: freq.size,
    next: m.predict(keys.slice(-m.order), 3),
    evaluation: {
      evaluated,
      top1Accuracy: round(top1 / evaluated, 4),
      top3Accuracy: round(top3 / evaluated, 4),
      baselineTop1Accuracy: round(base / evaluated, 4),
    },
  }
}

export function round(x: number, d: number): number {
  const f = 10 ** d
  return Math.round(x * f) / f
}
