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
import { l2, signatureOf, type HarmonicSignature } from "./signature"

export type BaselineState = { embedderId: string; vector: number[]; samples: number; updatedAt: string }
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
  constructor(readonly file: string | null = path.join(harmonicDataDir(), "baseline.json"), readonly alpha = envNum("HARMONIC_BASELINE_ALPHA") ?? 0.1) {
    if (!file) return
    try {
      const j = JSON.parse(fs.readFileSync(file, "utf8"))
      for (const s of j?.states ?? []) this.states.set(s.embedderId, s)
    } catch {
      /* none */
    }
  }
  private save() {
    if (!this.file) return
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ schema: "harmonic.baseline/v1", states: [...this.states.values()] }), { mode: 0o600 })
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
  summary() {
    return [...this.states.values()].map((s) => ({ embedderId: s.embedderId, samples: s.samples, dims: s.vector.length, updatedAt: s.updatedAt }))
  }
  reset() {
    this.states.clear()
    this.save()
  }
}
