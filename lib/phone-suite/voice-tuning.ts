/**
 * Voice tuning that improves over time — a small, measurable bandit, not a claim of "feeling".
 *
 * Arms = ElevenLabs voice_settings presets (stability / style / speed). For each caller prosody
 * label (calm / neutral / activated / agitated / baseline-building) the hub picks an arm by UCB1
 * over recorded rewards. Rewards come from two real sources:
 *   1. the caller's NEXT utterance: reward = clamp(-(Δarousal), -2, 2) when the caller was
 *      activated/agitated (de-escalation is good), else clamp(1 - |Δarousal|, -1, 1) (keep steady);
 *   2. operator ratings in the hub UI (1–5 → -1…+1, weighted ×2).
 * Every pick and reward is logged in voice-tuning.json, so "better on tone" is a number you can read.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import type { ProsodyLabel } from "./prosody"
import { readJson, writeJson, type SuiteHooks } from "./store"

export interface VoiceArm {
  id: string
  stability: number
  similarity_boost: number
  style: number
  speed: number
  describe: string
}

export const ARMS: VoiceArm[] = [
  { id: "steady", stability: 0.7, similarity_boost: 0.8, style: 0.1, speed: 0.95, describe: "steady, slightly slower" },
  { id: "warm", stability: 0.5, similarity_boost: 0.8, style: 0.35, speed: 1.0, describe: "warm, natural pace" },
  { id: "bright", stability: 0.4, similarity_boost: 0.75, style: 0.55, speed: 1.05, describe: "bright, expressive" },
  { id: "soothing", stability: 0.8, similarity_boost: 0.85, style: 0.2, speed: 0.9, describe: "soothing, slow" },
]

interface ArmStats { n: number; sum: number }
interface TuningBook {
  stats: Record<string, Record<string, ArmStats>>
  pending: Record<string, { label: ProsodyLabel; arm: string; arousal: number | null; at: number }>
  log: Array<{ at: string; label: string; arm: string; reward: number; source: "prosody" | "operator" }>
}
const FILE = "voice-tuning.json"
const empty = (): TuningBook => ({ stats: {}, pending: {}, log: [] })

export function pickArm(label: ProsodyLabel, h?: SuiteHooks): VoiceArm {
  const book = readJson<TuningBook>(FILE, empty(), h)
  const s = book.stats[label] ?? {}
  const total = Object.values(s).reduce((a, x) => a + x.n, 0)
  let best = ARMS[label === "agitated" ? 3 : 1]
  let bestScore = -Infinity
  for (const arm of ARMS) {
    const st = s[arm.id]
    const score = !st || st.n === 0 ? Infinity : st.sum / st.n + Math.sqrt((2 * Math.log(Math.max(1, total))) / st.n)
    if (score > bestScore) {
      bestScore = score
      best = arm
    }
    if (score === Infinity) break
  }
  return best
}

/** Remember which arm answered this caller so the next utterance can score it. */
export function notePick(callerKey: string, label: ProsodyLabel, arm: VoiceArm, arousal: number | null, at: number, h?: SuiteHooks) {
  const book = readJson<TuningBook>(FILE, empty(), h)
  book.pending[callerKey] = { label, arm: arm.id, arousal, at }
  writeJson(FILE, book, h)
}

function addReward(book: TuningBook, label: string, arm: string, reward: number, source: "prosody" | "operator", weight = 1) {
  book.stats[label] ??= {}
  const st = (book.stats[label][arm] ??= { n: 0, sum: 0 })
  st.n += weight
  st.sum += reward * weight
  book.log.push({ at: new Date().toISOString(), label, arm, reward: +reward.toFixed(3), source })
  book.log = book.log.slice(-1000)
}

/** Called with the caller's next measured arousal; returns the reward recorded (or null). */
export function rewardFromProsody(callerKey: string, nextArousal: number | null, h?: SuiteHooks): number | null {
  const book = readJson<TuningBook>(FILE, empty(), h)
  const p = book.pending[callerKey]
  if (!p || p.arousal == null || nextArousal == null) return null
  const d = nextArousal - p.arousal
  const reward = p.label === "activated" || p.label === "agitated" ? Math.max(-2, Math.min(2, -d)) : Math.max(-1, Math.min(1, 1 - Math.abs(d)))
  addReward(book, p.label, p.arm, reward, "prosody")
  delete book.pending[callerKey]
  writeJson(FILE, book, h)
  return reward
}

export function rateArm(label: string, arm: string, stars: number, h?: SuiteHooks): { ok: boolean; error?: string } {
  if (!ARMS.some((a) => a.id === arm)) return { ok: false, error: "unknown arm" }
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { ok: false, error: "stars must be 1–5" }
  const book = readJson<TuningBook>(FILE, empty(), h)
  addReward(book, label, arm, (stars - 3) / 2, "operator", 2)
  writeJson(FILE, book, h)
  return { ok: true }
}

export function tuningReport(h?: SuiteHooks) {
  const book = readJson<TuningBook>(FILE, empty(), h)
  const table = Object.entries(book.stats).map(([label, arms]) => ({
    label,
    arms: Object.entries(arms).map(([arm, st]) => ({ arm, n: st.n, meanReward: st.n ? +(st.sum / st.n).toFixed(3) : null })),
  }))
  return { arms: ARMS, table, recent: book.log.slice(-20).reverse(), samples: book.log.length }
}
