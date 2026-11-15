/**
 * EchoPulse DSP core — real computation only (no simulated output).
 * Radix-2 FFT, Hann window, Welch PSD, STFT spectrogram, peak picking with
 * parabolic interpolation, band energy, and robust statistics.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export function nextPow2(n: number): number {
  let p = 1
  while (p < n) p <<= 1
  return p
}

/** In-place iterative radix-2 complex FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  if (n !== im.length) throw new Error("fft: re/im length mismatch")
  if (n === 0 || (n & (n - 1)) !== 0) throw new Error("fft: length must be a power of two")
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t
      t = im[i]; im[i] = im[j]; im[j] = t
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    const half = len >> 1
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = i + k
        const b = a + half
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

export function hann(n: number): Float64Array {
  const w = new Float64Array(n)
  if (n === 1) {
    w[0] = 1
    return w
  }
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))
  return w
}

export interface Spectrum {
  freqs: Float64Array
  power: Float64Array
  binHz: number
  nfft: number
  segments: number
}

/**
 * Welch power spectral density of a real signal (one-sided, Hann window, 50% overlap).
 * Power is in linear units (mean |X|^2 / sum(w^2)); relative comparisons only.
 */
export function welchReal(x: ArrayLike<number>, fs: number, nperseg = 4096): Spectrum {
  const n = x.length
  if (n === 0) throw new Error("welchReal: empty signal")
  const seg = Math.min(nextPow2(Math.min(nperseg, n)), nextPow2(n))
  const w = hann(seg)
  let wss = 0
  for (let i = 0; i < seg; i++) wss += w[i] * w[i]
  const hop = Math.max(1, seg >> 1)
  const bins = (seg >> 1) + 1
  const acc = new Float64Array(bins)
  let segments = 0
  const re = new Float64Array(seg)
  const im = new Float64Array(seg)
  for (let start = 0; start === 0 || start + seg <= n; start += hop) {
    let mean = 0
    const avail = Math.min(seg, n - start)
    for (let i = 0; i < avail; i++) mean += x[start + i]
    mean /= avail
    for (let i = 0; i < seg; i++) {
      re[i] = i < avail ? (x[start + i] - mean) * w[i] : 0
      im[i] = 0
    }
    fft(re, im)
    for (let k = 0; k < bins; k++) acc[k] += re[k] * re[k] + im[k] * im[k]
    segments++
    if (start + seg > n) break
  }
  const freqs = new Float64Array(bins)
  const binHz = fs / seg
  for (let k = 0; k < bins; k++) {
    freqs[k] = k * binHz
    acc[k] = acc[k] / segments / wss
  }
  return { freqs, power: acc, binHz, nfft: seg, segments }
}

/**
 * Welch PSD of complex baseband IQ. Two-sided, fft-shifted; freqs are absolute
 * (centerHz + offset) when centerHz is known, else offsets from 0.
 */
export function welchComplex(i: ArrayLike<number>, q: ArrayLike<number>, fs: number, centerHz: number | null, nperseg = 4096): Spectrum {
  const n = Math.min(i.length, q.length)
  if (n === 0) throw new Error("welchComplex: empty signal")
  const seg = Math.min(nextPow2(Math.min(nperseg, n)), nextPow2(n))
  const w = hann(seg)
  let wss = 0
  for (let k = 0; k < seg; k++) wss += w[k] * w[k]
  const hop = Math.max(1, seg >> 1)
  const acc = new Float64Array(seg)
  let segments = 0
  const re = new Float64Array(seg)
  const im = new Float64Array(seg)
  for (let start = 0; start === 0 || start + seg <= n; start += hop) {
    const avail = Math.min(seg, n - start)
    for (let k = 0; k < seg; k++) {
      re[k] = k < avail ? i[start + k] * w[k] : 0
      im[k] = k < avail ? q[start + k] * w[k] : 0
    }
    fft(re, im)
    for (let k = 0; k < seg; k++) acc[k] += re[k] * re[k] + im[k] * im[k]
    segments++
    if (start + seg > n) break
  }
  const half = seg >> 1
  const power = new Float64Array(seg)
  const freqs = new Float64Array(seg)
  const binHz = fs / seg
  const c = centerHz ?? 0
  for (let k = 0; k < seg; k++) {
    const src = (k + half) % seg
    power[k] = acc[src] / segments / wss
    freqs[k] = c + (k - half) * binHz
  }
  return { freqs, power, binHz, nfft: seg, segments }
}

export interface Peak {
  frequencyHz: number
  power: number
  bin: number
}

/** Top-N local maxima with parabolic (log-power) interpolation and a minimum bin separation. */
export function findPeaks(spec: Spectrum, count = 5, minSeparationHz = 0, skipDc = true): Peak[] {
  const { power, freqs, binHz } = spec
  const n = power.length
  const cands: number[] = []
  for (let k = 1; k < n - 1; k++) {
    if (skipDc && Math.abs(freqs[k]) < binHz * 1.5 && freqs[0] >= 0) continue
    if (power[k] > power[k - 1] && power[k] >= power[k + 1]) cands.push(k)
  }
  cands.sort((a, b) => power[b] - power[a])
  const sepBins = Math.max(1, Math.round(minSeparationHz / binHz))
  const chosen: number[] = []
  for (const k of cands) {
    if (chosen.every((c) => Math.abs(c - k) >= sepBins)) chosen.push(k)
    if (chosen.length >= count) break
  }
  return chosen.map((k) => {
    const a = Math.log(power[k - 1] + 1e-300)
    const b = Math.log(power[k] + 1e-300)
    const c = Math.log(power[k + 1] + 1e-300)
    const denom = a - 2 * b + c
    const delta = denom === 0 ? 0 : (0.5 * (a - c)) / denom
    return { frequencyHz: freqs[k] + delta * binHz, power: power[k], bin: k }
  })
}

export interface BandEnergy {
  label: string
  loHz: number
  hiHz: number
  fraction: number
}

export function bandEnergy(spec: Spectrum, bands: Array<{ label: string; loHz: number; hiHz: number }>): BandEnergy[] {
  let total = 0
  for (let k = 0; k < spec.power.length; k++) total += spec.power[k]
  return bands.map((b) => {
    let e = 0
    for (let k = 0; k < spec.power.length; k++) {
      const f = spec.freqs[k]
      if (f >= b.loHz && f < b.hiHz) e += spec.power[k]
    }
    return { ...b, fraction: total > 0 ? e / total : 0 }
  })
}

export function spectralCentroid(spec: Spectrum): number {
  let num = 0
  let den = 0
  for (let k = 0; k < spec.power.length; k++) {
    num += spec.freqs[k] * spec.power[k]
    den += spec.power[k]
  }
  return den > 0 ? num / den : 0
}

/** Geometric / arithmetic mean of power: ~1 for white noise, ~0 for pure tones. */
export function spectralFlatness(spec: Spectrum): number {
  let logSum = 0
  let sum = 0
  const n = spec.power.length
  for (let k = 0; k < n; k++) {
    const p = spec.power[k] + 1e-300
    logSum += Math.log(p)
    sum += p
  }
  const am = sum / n
  return am > 0 ? Math.exp(logSum / n) / am : 0
}

export interface Spectrogram {
  frames: number
  bins: number
  hopSeconds: number
  binHz: number
  /** per-frame energy (sum of power) — used for timing / burst analysis */
  frameEnergy: number[]
  /** per-frame dominant frequency */
  frameDominantHz: number[]
  /** dB matrix, frames x bins, downsampled to at most maxBins columns for display */
  db: number[][]
}

export function spectrogramReal(x: ArrayLike<number>, fs: number, nperseg = 1024, hop = 512, maxBins = 128): Spectrogram {
  const seg = nextPow2(nperseg)
  const w = hann(seg)
  const bins = (seg >> 1) + 1
  const re = new Float64Array(seg)
  const im = new Float64Array(seg)
  const frameEnergy: number[] = []
  const frameDominantHz: number[] = []
  const db: number[][] = []
  const group = Math.max(1, Math.ceil(bins / maxBins))
  for (let start = 0; start + seg <= x.length; start += hop) {
    for (let k = 0; k < seg; k++) {
      re[k] = x[start + k] * w[k]
      im[k] = 0
    }
    fft(re, im)
    let e = 0
    let best = 1
    let bestP = -1
    const row: number[] = []
    let gsum = 0
    let gcount = 0
    for (let k = 0; k < bins; k++) {
      const p = re[k] * re[k] + im[k] * im[k]
      e += p
      if (k > 0 && p > bestP) {
        bestP = p
        best = k
      }
      gsum += p
      gcount++
      if (gcount === group || k === bins - 1) {
        row.push(Number((10 * Math.log10(gsum / gcount + 1e-20)).toFixed(2)))
        gsum = 0
        gcount = 0
      }
    }
    frameEnergy.push(e)
    frameDominantHz.push((best * fs) / seg)
    db.push(row)
  }
  return { frames: db.length, bins: db[0]?.length ?? 0, hopSeconds: hop / fs, binHz: (fs / seg) * group, frameEnergy, frameDominantHz, db }
}

export function rms(x: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < x.length; i++) s += x[i] * x[i]
  return x.length ? Math.sqrt(s / x.length) : 0
}

// ---------------------------------------------------------------- statistics

export function mean(v: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < v.length; i++) s += v[i]
  return v.length ? s / v.length : NaN
}

export function stddev(v: ArrayLike<number>): number {
  const m = mean(v)
  let s = 0
  for (let i = 0; i < v.length; i++) s += (v[i] - m) ** 2
  return v.length > 1 ? Math.sqrt(s / (v.length - 1)) : 0
}

export function median(v: ArrayLike<number>): number {
  const a = Array.from(v).sort((x, y) => x - y)
  if (!a.length) return NaN
  const mid = a.length >> 1
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2
}

/** Median absolute deviation (unscaled). */
export function mad(v: ArrayLike<number>): number {
  const m = median(v)
  return median(Array.from(v, (x) => Math.abs(x - m)))
}

export interface AnomalyHit {
  index: number
  value: number
  score: number
}

/**
 * Robust MAD outliers: score = 0.6745 (x - median) / MAD (Iglewicz & Hoaglin), default |score| > 3.5.
 * Falls back to plain z-score when MAD is 0. Returns the method actually used.
 */
export function detectOutliers(
  v: ArrayLike<number>,
  opts: { threshold?: number; method?: "robust-mad" | "z-score" } = {},
): { method: "robust-mad" | "z-score"; threshold: number; hits: AnomalyHit[] } {
  const arr = Array.from(v).filter((x) => Number.isFinite(x))
  if (arr.length < 3) return { method: opts.method ?? "robust-mad", threshold: opts.threshold ?? 3.5, hits: [] }
  let method = opts.method ?? "robust-mad"
  const med = median(arr)
  const m = mad(arr)
  if (method === "robust-mad" && m === 0) method = "z-score"
  const threshold = opts.threshold ?? (method === "robust-mad" ? 3.5 : 3)
  const mu = mean(arr)
  const sd = stddev(arr)
  const hits: AnomalyHit[] = []
  for (let i = 0; i < v.length; i++) {
    const x = v[i]
    if (!Number.isFinite(x)) continue
    const score = method === "robust-mad" ? (0.6745 * (x - med)) / m : sd > 0 ? (x - mu) / sd : 0
    if (Math.abs(score) > threshold) hits.push({ index: i, value: x, score: Number(score.toFixed(4)) })
  }
  return { method, threshold, hits }
}

export function summarize(v: ArrayLike<number>) {
  const arr = Array.from(v).filter((x) => Number.isFinite(x))
  if (!arr.length) return { count: 0, min: null, max: null, mean: null, median: null, std: null, mad: null }
  return {
    count: arr.length,
    min: arr.reduce((a, b) => (b < a ? b : a), Infinity),
    max: arr.reduce((a, b) => (b > a ? b : a), -Infinity),
    mean: mean(arr),
    median: median(arr),
    std: stddev(arr),
    mad: mad(arr),
  }
}
