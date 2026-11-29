/**
 * Prosody: tone / emotion SIGNALS computed from the caller's audio — real measurements, no guessing.
 *
 * Features (per utterance): RMS energy (dBFS), pitch F0 via normalized autocorrelation on voiced
 * frames, pitch spread (semitones std), voiced fraction, onset rate (energy-rise events/s, a
 * speaking-rate proxy), and pause fraction. A per-caller baseline (running mean/var, Welford) turns
 * those into z-scores; the state label is a deterministic rule over z-scores:
 *   arousal = mean(z_energy, z_pitch, z_spread, z_rate)   → calm / neutral / activated / agitated
 *   shift   = |arousal − previous arousal| > 1.0           → "tone shift" flag
 * Labels are COMPUTED PROSODY STATES, not felt emotion and not lie/stress detection. Until a caller
 * has ≥ 3 utterances the label is "baseline-building" (absolute values only).
 * Decoders: RIFF/WAVE PCM16 and G.711 µ-law (Twilio recordings are 8 kHz mono WAV).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface Pcm {
  sampleRate: number
  samples: Float32Array
}

export interface ProsodyFeatures {
  durationSec: number
  rmsDb: number
  f0Hz: number | null
  f0SpreadSemitones: number | null
  voicedFraction: number
  onsetRate: number
  pauseFraction: number
  frames: number
}

export interface ProsodyBaseline {
  n: number
  mean: Record<BaselineKey, number>
  m2: Record<BaselineKey, number>
  lastArousal: number | null
}

type BaselineKey = "rmsDb" | "f0Hz" | "f0SpreadSemitones" | "onsetRate"
const KEYS: BaselineKey[] = ["rmsDb", "f0Hz", "f0SpreadSemitones", "onsetRate"]

export type ProsodyLabel = "baseline-building" | "calm" | "neutral" | "activated" | "agitated" | "silent"

export interface ProsodyState {
  label: ProsodyLabel
  arousal: number | null
  z: Partial<Record<BaselineKey, number>>
  toneShift: boolean
  baselineN: number
  note: "computed prosody state — not felt emotion, not stress/lie detection"
}

function muLawDecode(u: number): number {
  u = ~u & 0xff
  const sign = u & 0x80
  const exponent = (u >> 4) & 0x07
  const mantissa = u & 0x0f
  let s = ((mantissa << 3) + 0x84) << exponent
  s -= 0x84
  return (sign ? -s : s) / 32768
}

/** Parse a RIFF/WAVE buffer (PCM16 or µ-law, any channel count → mono). Throws on unsupported input. */
export function decodeWav(buf: Uint8Array): Pcm {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const tag = (o: number) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3])
  if (buf.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a RIFF/WAVE file")
  let off = 12
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null
  while (off + 8 <= buf.length) {
    const id = tag(off)
    const size = dv.getUint32(off + 4, true)
    const body = off + 8
    if (id === "fmt ") {
      fmt = { format: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) }
    } else if (id === "data") {
      if (!fmt) throw new Error("data chunk before fmt chunk")
      const end = Math.min(buf.length, body + size)
      const ch = Math.max(1, fmt.channels)
      if (fmt.format === 1 && fmt.bits === 16) {
        const frames = Math.floor((end - body) / (2 * ch))
        const out = new Float32Array(frames)
        for (let i = 0; i < frames; i++) {
          let acc = 0
          for (let c = 0; c < ch; c++) acc += dv.getInt16(body + (i * ch + c) * 2, true)
          out[i] = acc / ch / 32768
        }
        return { sampleRate: fmt.rate, samples: out }
      }
      if (fmt.format === 7 && fmt.bits === 8) {
        const frames = Math.floor((end - body) / ch)
        const out = new Float32Array(frames)
        for (let i = 0; i < frames; i++) {
          let acc = 0
          for (let c = 0; c < ch; c++) acc += muLawDecode(buf[body + i * ch + c])
          out[i] = acc / ch
        }
        return { sampleRate: fmt.rate, samples: out }
      }
      throw new Error(`unsupported WAV format ${fmt.format}/${fmt.bits}-bit`)
    }
    off = body + size + (size % 2)
  }
  throw new Error("no data chunk")
}

/** Encode mono float PCM as a PCM16 WAV (used by tests and by the STT sidecar hand-off). */
export function encodeWav(p: Pcm): Uint8Array {
  const n = p.samples.length
  const buf = new Uint8Array(44 + n * 2)
  const dv = new DataView(buf.buffer)
  const w = (o: number, s: string) => [...s].forEach((c, i) => (buf[o + i] = c.charCodeAt(0)))
  w(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ")
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true)
  dv.setUint32(24, p.sampleRate, true); dv.setUint32(28, p.sampleRate * 2, true)
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, p.samples[i])) * 32767, true)
  return buf
}

/** F0 of one frame by normalized autocorrelation in [70, 400] Hz; null when unvoiced (peak < 0.5). */
export function frameF0(frame: Float32Array, rate: number): number | null {
  const minLag = Math.floor(rate / 400)
  const maxLag = Math.min(frame.length - 1, Math.ceil(rate / 70))
  let e0 = 0
  for (let i = 0; i < frame.length; i++) e0 += frame[i] * frame[i]
  if (e0 <= 1e-9) return null
  let best = -1
  let bestLag = 0
  const r = new Float64Array(maxLag + 2)
  for (let lag = minLag; lag <= maxLag + 1 && lag < frame.length; lag++) {
    let s = 0
    let e1 = 0
    let e2 = 0
    for (let i = 0; i + lag < frame.length; i++) {
      s += frame[i] * frame[i + lag]
      e1 += frame[i] * frame[i]
      e2 += frame[i + lag] * frame[i + lag]
    }
    r[lag] = s / Math.sqrt(e1 * e2 + 1e-12)
  }
  // global max first, then the SMALLEST-lag local peak within 85 % of it (avoids octave-down errors
  // where the 2-period lag correlates as well as the true period)
  let max = -1
  for (let lag = minLag; lag <= maxLag; lag++) if (r[lag] > max) max = r[lag]
  if (max < 0.5) return null
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (r[lag] >= 0.85 * max && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
      best = r[lag]
      bestLag = lag
      break
    }
  }
  if (best < 0.5 || !bestLag) return null
  // parabolic interpolation around the peak for sub-sample accuracy
  const a = r[bestLag - 1], b = r[bestLag], c = r[bestLag + 1]
  const d = a - 2 * b + c
  const shift = d !== 0 ? (0.5 * (a - c)) / d : 0
  return rate / (bestLag + Math.max(-0.5, Math.min(0.5, shift)))
}

export function analyzeProsody(p: Pcm): ProsodyFeatures {
  const rate = p.sampleRate
  const frameLen = Math.max(64, Math.round(rate * 0.04))
  const hop = Math.max(32, Math.round(rate * 0.02))
  const energies: number[] = []
  const f0s: number[] = []
  let voiced = 0
  for (let start = 0; start + frameLen <= p.samples.length; start += hop) {
    const f = p.samples.subarray(start, start + frameLen)
    let e = 0
    for (let i = 0; i < f.length; i++) e += f[i] * f[i]
    const rms = Math.sqrt(e / f.length)
    energies.push(rms)
    if (rms > 0.01) {
      const f0 = frameF0(f, rate)
      if (f0) {
        f0s.push(f0)
        voiced++
      }
    }
  }
  const frames = energies.length
  const durationSec = p.samples.length / rate
  let total = 0
  for (let i = 0; i < p.samples.length; i++) total += p.samples[i] * p.samples[i]
  const rmsAll = Math.sqrt(total / Math.max(1, p.samples.length))
  const rmsDb = rmsAll > 0 ? 20 * Math.log10(rmsAll) : -120
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b)
    return s.length ? s[Math.floor(s.length / 2)] : 0
  }
  const f0Hz = f0s.length >= 3 ? median(f0s) : null
  let spread: number | null = null
  if (f0Hz && f0s.length >= 3) {
    const st = f0s.map((f) => 12 * Math.log2(f / f0Hz))
    const m = st.reduce((a, b) => a + b, 0) / st.length
    spread = Math.sqrt(st.reduce((a, b) => a + (b - m) ** 2, 0) / st.length)
  }
  const silence = 0.01
  let onsets = 0
  let pauses = 0
  for (let i = 0; i < frames; i++) {
    if (energies[i] < silence) pauses++
    if (i > 0 && energies[i - 1] < silence && energies[i] >= silence * 2) onsets++
  }
  return {
    durationSec: +durationSec.toFixed(3),
    rmsDb: +rmsDb.toFixed(2),
    f0Hz: f0Hz ? +f0Hz.toFixed(1) : null,
    f0SpreadSemitones: spread != null ? +spread.toFixed(3) : null,
    voicedFraction: frames ? +(voiced / frames).toFixed(3) : 0,
    onsetRate: durationSec > 0 ? +(onsets / durationSec).toFixed(3) : 0,
    pauseFraction: frames ? +(pauses / frames).toFixed(3) : 1,
    frames,
  }
}

export function emptyBaseline(): ProsodyBaseline {
  const z = () => ({ rmsDb: 0, f0Hz: 0, f0SpreadSemitones: 0, onsetRate: 0 })
  return { n: 0, mean: z(), m2: z(), lastArousal: null }
}

/** Score an utterance against the caller's baseline, then fold it into the baseline (Welford). */
export function scoreAndUpdate(f: ProsodyFeatures, b: ProsodyBaseline): { state: ProsodyState; baseline: ProsodyBaseline } {
  const note = "computed prosody state — not felt emotion, not stress/lie detection" as const
  const next: ProsodyBaseline = { n: b.n, mean: { ...b.mean }, m2: { ...b.m2 }, lastArousal: b.lastArousal }
  if (f.voicedFraction < 0.05 || f.rmsDb < -50) {
    return { state: { label: "silent", arousal: null, z: {}, toneShift: false, baselineN: b.n, note }, baseline: next }
  }
  const z: Partial<Record<BaselineKey, number>> = {}
  if (b.n >= 3) {
    for (const k of KEYS) {
      const v = f[k]
      if (v == null) continue
      const sd = Math.sqrt(b.m2[k] / (b.n - 1))
      z[k] = +((v - b.mean[k]) / Math.max(sd, k === "rmsDb" ? 1.5 : k === "f0Hz" ? 8 : 0.25)).toFixed(3)
    }
  }
  // fold in
  next.n = b.n + 1
  for (const k of KEYS) {
    const v = f[k] ?? b.mean[k]
    const d = v - next.mean[k]
    next.mean[k] += d / next.n
    next.m2[k] += d * (v - next.mean[k])
  }
  if (b.n < 3) {
    return { state: { label: "baseline-building", arousal: null, z, toneShift: false, baselineN: next.n, note }, baseline: next }
  }
  const zs = Object.values(z).filter((x): x is number => typeof x === "number")
  const arousal = zs.length ? +(zs.reduce((a, c) => a + c, 0) / zs.length).toFixed(3) : 0
  const label: ProsodyLabel = arousal < -0.75 ? "calm" : arousal < 0.75 ? "neutral" : arousal < 1.75 ? "activated" : "agitated"
  const toneShift = b.lastArousal != null && Math.abs(arousal - b.lastArousal) > 1.0
  next.lastArousal = arousal
  return { state: { label, arousal, z, toneShift, baselineN: next.n, note }, baseline: next }
}
