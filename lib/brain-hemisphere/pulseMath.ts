/**
 * PulseMath — faithful TS port of ty.brain.PulseMath (Kotlin).
 * Fibonacci, φ backoff, standing-wave phase, pink/brown noise, pulse train.
 * These are scheduling heuristics / visual metaphor — not cognition.
 */
import type { NoiseSample, PulseSnapshot } from "./types"

export const PHI = 1.618033988749895

export function fibonacci(n: number): number {
  if (!Number.isInteger(n) || n < 0) throw new Error("n >= 0")
  if (n <= 1) return n
  let a = 0
  let b = 1
  for (let i = 0; i < n - 1; i++) {
    const c = a + b
    a = b
    b = c
  }
  return b
}

export function fibonacciSequence(count: number): number[] {
  return Array.from({ length: Math.max(0, count) }, (_, i) => fibonacci(i))
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Shard / fanout size from Fib index (clamped). */
export function fibShardSize(index: number, min = 1, max = 144): number {
  return clamp(fibonacci(clamp(index, 0, 20)), min, max)
}

/** φ-based exponential backoff in ms (Kotlin: toLong() truncation). */
export function phiBackoffMs(attempt: number, baseMs = 50): number {
  const a = Math.max(0, attempt)
  return Math.min(Math.trunc(baseMs * Math.pow(PHI, a)), 60_000)
}

/** Standing-wave phase using π (Kotlin `%` == JS `%` for these positive inputs). */
export function standingWavePhase(t: number, hz: number, phase0 = 0): number {
  const omega = 2 * Math.PI * hz
  return (omega * t + phase0) % (2 * Math.PI)
}

export function isConstructive(phase: number, lockThreshold = 0.65): boolean {
  return Math.abs(Math.cos(phase)) >= lockThreshold
}

export function amplitudeAt(phase: number): number {
  return Math.cos(phase)
}

/** Seedable RNG (mulberry32) so tests are deterministic; Kotlin uses Random.Default. */
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Pink noise (~1/f) via Voss-McCartney stacked generators. */
export class PinkNoise {
  private rows: number[]
  private counter = 0
  constructor(private rng: () => number = Math.random) {
    this.rows = Array.from({ length: 16 }, () => this.rng() * 2 - 1)
  }
  next(): number {
    this.counter++
    let sum = 0
    let bit = 1
    for (let i = 0; i < this.rows.length; i++) {
      if ((this.counter & bit) !== 0) this.rows[i] = this.rng() * 2 - 1
      sum += this.rows[i]
      bit = bit << 1
    }
    return sum / this.rows.length
  }
}

/** Brown noise (1/f²) — integrated white with leak. */
export class BrownNoise {
  private state = 0
  constructor(
    private rng: () => number = Math.random,
    private leak = 0.02,
  ) {}
  next(): number {
    const white = this.rng() * 2 - 1
    this.state = clamp(this.state * (1 - this.leak) + white * this.leak * 8, -1, 1)
    return this.state
  }
}

export function pulseTrain(count: number, dtMs: number, jitterMs = 0, rng: () => number = Math.random): number[] {
  let t = 0
  return Array.from({ length: Math.max(0, count) }, () => {
    const j = jitterMs > 0 ? Math.floor(rng() * (2 * jitterMs + 1)) - jitterMs : 0
    t += Math.max(1, dtMs + j)
    return t
  })
}

export function samplePair(pink: PinkNoise = new PinkNoise(), brown: BrownNoise = new BrownNoise()): NoiseSample {
  return { pink: pink.next(), brown: brown.next() }
}

/** Explore vs wander: pink for explore, brown for long wander. */
export function exploreWeight(pink: number, brown: number): number {
  const p = Math.abs(pink)
  const b = Math.abs(brown)
  return p + b < 1e-9 ? 0.5 : p / (p + b)
}

export function phaseSnapshot(tick: number, hz: number, dtMs = 16): PulseSnapshot {
  const tSec = (tick * dtMs) / 1000
  const phase = standingWavePhase(tSec, hz)
  return {
    phase,
    constructive: isConstructive(phase),
    phiBackoffMs: phiBackoffMs(tick % 8),
    fibShard: fibShardSize((tick % 13) + 3),
    tick,
  }
}
