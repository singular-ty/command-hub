/**
 * Operator baseline + tuning drift (harmonic resonance core).
 * The baseline is an exponential moving average (α = HARMONIC_BASELINE_ALPHA, default 0.1) of the operator's own
 * prompt glyph vectors, kept per embedder (vectors from different embedders are never mixed) and persisted to
 * HARMONIC_DATA_DIR/baseline.json. "Drift" = an output's measured resonance with the prompt or with the baseline
 * falling below a threshold. "Return to self" = one re-anchored retry, with before/after resonance measured.
 * The gate compares the VECTOR-cosine term of the resonance (not the blended score): on a 7-pair spot check with the
 * local lexical embedder the chroma/spectrum terms sat at a high floor (0.46–0.87) even for unrelated text, so they do
 * not discriminate on their own (docs/HARMONIC_RESONANCE_AI.md §Measured). Thresholds are UNCALIBRATED defaults per
 * embedder kind (env-overridable) — no drift-detection accuracy has been measured.
 * USER-ORIGINATED: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. CO-DESIGNED with Grok Bot.
 */
import fs from "node:fs"
import path from "node:path"
import { harmonicDataDir } from "./spiral"
import { cos, l2, signatureOf, type HarmonicSignature } from "./signature"
import { signals7 } from "./signals7"

export type BaselineState = { embedderId: string; vector: number[]; samples: number; updatedAt: string }
/** Running mean + covariance of the operator's seven signals (Welford, full 7×7). */
export type SignalStats = { n: number; mean: number[]; m2: number[][] }
const emptyStats = (): SignalStats => ({ n: 0, mean: new Array(7).fill(0), m2: Array.from({ length: 7 }, () => new Array(7).fill(0)) })

/** Solve (Σ + λI) x = d by Gauss–Jordan; returns null if singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length
  const M = A.map((r, i) => [...r, b[i]])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    if (Math.abs(M[p][c]) < 1e-12) return null
    ;[M[c], M[p]] = [M[p], M[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = M[r][c] / M[c][c]
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]
    }
  }
  return M.map((r, i) => r[n] / r[i])
}

export function mahalanobis(x: ArrayLike<number>, st: SignalStats, ridge = 0.01): number | null {
  if (st.n < 2) return null
  const cov = st.m2.map((r, i) => r.map((v, j) => v / (st.n - 1) + (i === j ? ridge : 0)))
  const d = st.mean.map((m, i) => (x[i] ?? 0) - m)
  const y = solve(cov, d)
  if (!y) return null
  return Math.round(Math.sqrt(Math.max(0, d.reduce((a, di, i) => a + di * y[i], 0))) * 10000) / 10000
}

export type Thresholds = { prompt: number; baseline: number; minBaselineSamples: number }

const envNum = (k: string): number | null => {
  const v = process.env[k]?.trim()
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function thresholdsFor(kind: "model" | "local"): Thresholds {
  const d = kind === "model" ? { prompt: 0.5, baseline: 0.4 } : { prompt: 0.1, baseline: 0.05 }
  return {
    prompt: envNum("HARMONIC_TUNE_PROMPT_MIN") ?? d.prompt,
    baseline: envNum("HARMONIC_TUNE_BASELINE_MIN") ?? d.baseline,
    minBaselineSamples: envNum("HARMONIC_BASELINE_MIN_SAMPLES") ?? 5,
  }
}

export class OperatorBaseline {
  private states = new Map<string, BaselineState>()
  private stats: SignalStats = emptyStats()
  constructor(readonly file: string | null = process.env.HR_BASELINE_PATH?.trim() || path.join(harmonicDataDir(), "baseline.json"), readonly alpha = envNum("HARMONIC_BASELINE_ALPHA") ?? 0.1) {
    if (!file) return
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"))
      for (const s of j?.states ?? []) this.states.set(s.embedderId, s)
      if (j?.signals?.n >= 0 && Array.isArray(j.signals.mean)) this.stats = j.signals
    } catch {
      /* none */
    }
  }
  private save() {
    if (!this.file) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ schema: "harmonic.baseline/v1", states: [...this.states.values()], signals: this.stats }), { mode: 0o600 })
    fs.renameSync(tmp, this.file)
  }
  get(embedderId: string): (BaselineState & { signature: HarmonicSignature }) | null {
    const s = this.states.get(embedderId)
    return s ? { ...s, signature: signatureOf(s.vector, embedderId) } : null
  }
  update(embedderId: string, vector: number[]) {
    if (!vector.length) return
    const s = this.states.get(embedderId)
    const v = l2(vector)
    const next = s && s.vector.length === v.length ? l2(s.vector.map((x, i) => (1 - this.alpha) * x + this.alpha * v[i])) : v
    this.states.set(embedderId, { embedderId, vector: next, samples: (s && s.vector.length === v.length ? s.samples : 0) + 1, updatedAt: new Date().toISOString() })
    this.save()
  }
  /** Add one operator text to the seven-signal statistics (Welford). */
  updateSignals(text: string, save = true) {
    const x = Array.from(signals7(text))
    const st = this.stats
    st.n++
    const d = x.map((v, i) => v - st.mean[i])
    st.mean = st.mean.map((m, i) => m + d[i] / st.n)
    const d2 = x.map((v, i) => v - st.mean[i])
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) st.m2[i][j] += d[i] * d2[j]
    if (save) this.save()
  }
  persist() {
    this.save()
  }
  signalStats(): SignalStats {
    return this.stats
  }
  /** drift = mahalanobis(signals7) + (1 − cos(embedding, baseline)); null parts when the baseline is too thin. */
  drift(text: string, vector: number[] | null, embedderId: string | null) {
    const s = Array.from(signals7(text))
    const mahal = mahalanobis(s, this.stats)
    const b = embedderId ? this.states.get(embedderId) : undefined
    const embDist = b && vector && vector.length === b.vector.length ? Math.round((1 - cos(vector, b.vector)) * 10000) / 10000 : null
    const total = mahal == null && embDist == null ? null : Math.round(((mahal ?? 0) + (embDist ?? 0)) * 10000) / 10000
    return { signals7: s, mahalanobis: mahal, embeddingDistance: embDist, drift: total, samples: this.stats.n }
  }
  summary() {
    return [...this.states.values()].map((s) => ({ embedderId: s.embedderId, samples: s.samples, dims: s.vector.length, updatedAt: s.updatedAt }))
  }
  signalsSummary() {
    return { n: this.stats.n, mean: this.stats.mean.map((m) => Math.round(m * 10000) / 10000) }
  }
  reset() {
    this.states.clear()
    this.stats = emptyStats()
    this.save()
  }
}
