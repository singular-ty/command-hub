/**
 * Companion AI — tone / mood estimate computed from real signals.
 * Text: word valence lexicon, intensifiers, negation, exclamation/question density, caps ratio, length.
 * Voice (optional, from the browser WebAudio analyser): RMS energy and pitch estimate sent with the message.
 * Output is valence (−1..1) × arousal (0..1) on Russell's circumplex. An estimate, not mind-reading.
 */
const POS = "good great love awesome excellent amazing thanks thank happy glad nice cool perfect yes win winning brilliant excited beautiful wonderful fantastic proud calm safe works working fixed solid strong easy best".split(" ")
const NEG = "bad hate awful terrible broken fail failed failing wrong angry mad sad upset annoyed frustrated stupid worst never no slow stuck lost scared afraid worried tired sick hurt pain bug crash crashed error problem shit damn hell".split(" ")
const INTENS = new Set("very really so super extremely totally fucking freakin absolutely".split(" "))
const NEGATE = new Set("not no never dont don't isn't wasn't can't cannot won't".split(" "))

export interface VoiceSignals {
  rms?: number
  pitchHz?: number
  speechMs?: number
}
export interface ToneEstimate {
  valence: number
  arousal: number
  label: string
  features: Record<string, number>
  label_note: string
}

const r3 = (x: number) => Math.round(x * 1000) / 1000

export function estimateTone(text: string, voice?: VoiceSignals | null): ToneEstimate {
  const s = String(text ?? "")
  const words = s.toLowerCase().match(/[a-z']+/g) ?? []
  let score = 0
  let hits = 0
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    let v = POS.includes(w) ? 1 : NEG.includes(w) ? -1 : 0
    if (!v) continue
    if (i > 0 && INTENS.has(words[i - 1])) v *= 1.5
    if ((i > 0 && NEGATE.has(words[i - 1])) || (i > 1 && NEGATE.has(words[i - 2]))) v *= -0.7
    score += v
    hits++
  }
  const letters = s.replace(/[^A-Za-z]/g, "")
  const caps = letters.length ? s.replace(/[^A-Z]/g, "").length / letters.length : 0
  const excl = (s.match(/!/g) ?? []).length
  const quest = (s.match(/\?/g) ?? []).length
  const laugh = (s.match(/\b(lol|haha+|lmao|😂|🙂|😄)\b/gi) ?? []).length
  const valence = Math.max(-1, Math.min(1, (hits ? score / Math.max(3, hits) : 0) + laugh * 0.15))
  let arousal = Math.min(1, 0.2 + excl * 0.12 + (caps > 0.5 && letters.length > 6 ? 0.3 : 0) + Math.min(0.2, words.length / 400) + Math.min(0.2, quest * 0.05))
  const features: Record<string, number> = { words: words.length, lexiconHits: hits, rawValence: r3(score), capsRatio: r3(caps), exclamations: excl, questions: quest, laughs: laugh }
  if (voice && (voice.rms != null || voice.pitchHz != null)) {
    if (voice.rms != null) {
      features.voiceRms = r3(voice.rms)
      arousal = Math.min(1, arousal + Math.min(0.35, voice.rms * 2))
    }
    if (voice.pitchHz != null) {
      features.voicePitchHz = Math.round(voice.pitchHz)
      if (voice.pitchHz > 220) arousal = Math.min(1, arousal + 0.1)
    }
  }
  const label =
    valence > 0.25 ? (arousal > 0.55 ? "excited" : "content") : valence < -0.25 ? (arousal > 0.55 ? "frustrated" : "low") : arousal > 0.55 ? "intense" : "neutral"
  return { valence: r3(valence), arousal: r3(arousal), label, features, label_note: "computed from text/voice signals — an estimate, not felt or read" }
}
