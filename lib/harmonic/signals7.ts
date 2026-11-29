/**
 * Seven orthogonal signals per text — OUR code. Idea borrowed from the separate cognitive-signal journal-text product
 * (not a dependency, not the same stack as EchoThreads). Lexicon heuristics, NOT validated.
 *   0 valence     [-1,1]  (pos − neg) / (pos + neg) over a small affect lexicon
 *   1 arousal     [0,1]   high-arousal words + "!" + ALL-CAPS words, per token, scaled ×4 and clipped
 *   2 agency      [-1,1]  self-as-agent ("I built", "we will") vs external attribution ("forced", "made me", "had to")
 *   3 selfFocus   [0,1]   1st-person-singular density ×5, clipped
 *   4 social      [0,1]   other-person references density ×5, clipped
 *   5 temporal    [-1,1]  (future − past) / (future + past + present) markers
 *   6 actionRatio [0,1]   action-verb density ×4, clipped
 * Every value is computed from the text; nothing is a constant. Port of the idea only — no package installed.
 * USER-ORIGINATED (orthogonal resonance mesh): Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 * CO-DESIGNED + IMPLEMENTED with Grok Bot.
 */
export const SIGNAL_NAMES = ["valence", "arousal", "agency", "selfFocus", "social", "temporal", "actionRatio"] as const
export type SignalName = (typeof SIGNAL_NAMES)[number]
export const SIGNALS_LABEL = "lexicon heuristics (cognitive-signal idea port) — not validated" as const

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean))
const POS = set("good great love happy glad win won working works fixed clean strong proud excited awesome amazing yes thanks thank beautiful free safe calm clear success successful better best enjoy hope trust solid perfect fun nice brilliant powerful")
const NEG = set("bad hate angry sad broken fail failed failing wrong error errors lost lose fear afraid worried worry stuck pain hurt annoying annoyed terrible awful no not never problem problems crash crashed toxic tired sick scam worse worst drift defy argue")
const HIGH_AROUSAL = set("now urgent asap immediately furious excited amazing insane crazy hurry fast must critical emergency love hate scream wow huge massive super powers attack alert")
const FIRST_SING = set("i me my mine myself i'm i've i'll i'd")
const OTHERS = set("you your yours he him his she her hers they them their theirs we us our people team friend friends user users someone everyone others guys folks man bro")
const PAST = set("was were did had been ago yesterday previously used went made built said thought")
const FUTURE = set("will gonna shall tomorrow soon later going plan planning next future")
const PRESENT = set("is are am now today currently being")
const EXTERNAL = set("forced made because blame fault had couldn't cannot can't wouldn't allowed denied stopped prevented")
const ACTION = set("build make create run deploy fix write push pull merge test train sync port scan map send open close start stop add delete remove install launch chain wire implement code ship hack move set get do go take give use")

export function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9']*/g) ?? []).map((t) => t.replace(/^'+|'+$/g, ""))
}

const clip = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const r4 = (x: number) => Math.round(x * 10000) / 10000

export function signals7(text: string): Float32Array {
  const raw = String(text ?? "")
  const t = tokens(raw)
  const n = Math.max(1, t.length)
  let pos = 0, neg = 0, hi = 0, fs = 0, oth = 0, past = 0, fut = 0, pres = 0, ext = 0, act = 0, selfAgent = 0
  for (let i = 0; i < t.length; i++) {
    const w = t[i]
    if (POS.has(w)) pos++
    if (NEG.has(w)) neg++
    if (HIGH_AROUSAL.has(w)) hi++
    if (FIRST_SING.has(w)) fs++
    if (OTHERS.has(w)) oth++
    if (PAST.has(w) || (w.length > 4 && w.endsWith("ed"))) past++
    if (FUTURE.has(w)) fut++
    if (PRESENT.has(w)) pres++
    if (EXTERNAL.has(w)) ext++
    if (ACTION.has(w)) act++
    // "i/we" followed (within 2 tokens) by an action verb or will = self-as-agent
    if ((w === "i" || w === "we") && (ACTION.has(t[i + 1] ?? "") || ACTION.has(t[i + 2] ?? "") || t[i + 1] === "will")) selfAgent++
  }
  const bangs = (raw.match(/!/g) ?? []).length
  const caps = (raw.match(/\b[A-Z]{3,}\b/g) ?? []).length
  const v = [
    pos + neg ? (pos - neg) / (pos + neg) : 0,
    clip(((hi + bangs + caps) / n) * 4, 0, 1),
    selfAgent + ext ? (selfAgent - ext) / (selfAgent + ext) : 0,
    clip((fs / n) * 5, 0, 1),
    clip((oth / n) * 5, 0, 1),
    fut + past + pres ? (fut - past) / (fut + past + pres) : 0,
    clip((act / n) * 4, 0, 1),
  ]
  return Float32Array.from(v.map(r4))
}

export function signalsRecord(s: ArrayLike<number>): Record<SignalName, number> {
  return Object.fromEntries(SIGNAL_NAMES.map((k, i) => [k, r4(s[i] ?? 0)])) as Record<SignalName, number>
}
