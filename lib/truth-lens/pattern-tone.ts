/**
 * Pattern-board tone helpers (pure, client-safe). Each resonance card can carry the exact partials
 * its tone WAV plays (written by scripts/truth-lens/resonance.py via anchors.tone_partials). These
 * helpers only validate and format what the engine returned — nothing is invented: a card without
 * recorded partials yields null and the UI says so.
 */

export interface TonePartial {
  bin: number
  hz: number
  amp: number
}

export interface PatternTone {
  partials: TonePartial[]
  seconds: number | null
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null
}

/** Validate a card's `tone` block. Returns null when absent or malformed (never fills gaps). */
export function parseTone(card: Record<string, unknown> | null | undefined): PatternTone | null {
  const tone = card?.tone as Record<string, unknown> | undefined
  if (!tone || !Array.isArray(tone.partials)) return null
  const partials: TonePartial[] = []
  for (const raw of tone.partials as unknown[]) {
    const p = raw as Record<string, unknown>
    const hz = num(p?.hz)
    const amp = num(p?.amp)
    const bin = num(p?.bin)
    if (hz === null || amp === null || hz < 20 || hz > 20000 || amp < 0 || amp > 1) return null
    partials.push({ bin: bin ?? -1, hz, amp })
  }
  if (partials.length === 0) return null
  return { partials, seconds: num(tone.seconds) }
}

/** "5 partials · 130.81 / 196 / 261.63 Hz · 1.2 s" — the loudest partial first. */
export function toneSummary(tone: PatternTone | null): string | null {
  if (!tone) return null
  const hz = tone.partials.map((p) => String(Number(p.hz.toFixed(2))))
  return `${tone.partials.length} partial${tone.partials.length === 1 ? "" : "s"} · ${hz.join(" / ")} Hz${tone.seconds ? ` · ${tone.seconds} s` : ""}`
}

/** Bars for a tiny spectrum sketch: x on a log2 scale over 110–880 Hz (A2–A5), height = amp. */
export function toneBars(tone: PatternTone | null, width = 96, height = 24): Array<{ x: number; h: number; hz: number }> {
  if (!tone) return []
  const lo = Math.log2(110)
  const hi = Math.log2(880)
  return tone.partials.map((p) => {
    const t = (Math.log2(Math.min(Math.max(p.hz, 110), 880)) - lo) / (hi - lo)
    return { x: Math.round(t * (width - 4)) + 2, h: Math.max(1, Math.round(p.amp * (height - 2))), hz: p.hz }
  })
}
