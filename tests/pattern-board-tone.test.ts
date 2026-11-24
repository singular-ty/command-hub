/**
 * Pattern-board glyph/tone wiring: the card tone summary is built only from partials the resonance
 * engine recorded (anchors.tone_partials); malformed or missing data yields null, never filler.
 * Also checks the board UI renders the per-card media component and the route exposes media paths.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { parseTone, toneBars, toneSummary } from "@/lib/truth-lens/pattern-tone"

const card = {
  id: "pat:1",
  tone: {
    partials: [
      { bin: 2, hz: 123.47, amp: 1 },
      { bin: 4, hz: 138.59, amp: 0.6667 },
      { bin: 6, hz: 155.56, amp: 0.3333 },
    ],
    seconds: 1.2,
  },
}

describe("pattern tone helpers", () => {
  it("parses recorded partials and formats a summary", () => {
    const t = parseTone(card)
    expect(t?.partials).toHaveLength(3)
    expect(toneSummary(t)).toBe("3 partials · 123.47 / 138.59 / 155.56 Hz · 1.2 s")
  })
  it("returns null for cards without recorded partials or with out-of-range values", () => {
    expect(parseTone({ id: "x" })).toBeNull()
    expect(parseTone({ tone: { partials: [] } })).toBeNull()
    expect(parseTone({ tone: { partials: [{ hz: 5, amp: 1 }] } })).toBeNull()
    expect(parseTone({ tone: { partials: [{ hz: 200, amp: 3 }] } })).toBeNull()
    expect(parseTone({ tone: { partials: [{ hz: "200", amp: 1 }] } })).toBeNull()
    expect(toneSummary(null)).toBeNull()
    expect(toneBars(null)).toEqual([])
  })
  it("bars are monotone in frequency and scaled by amplitude", () => {
    const bars = toneBars(parseTone(card))
    expect(bars.map((b) => b.x)).toEqual([...bars.map((b) => b.x)].sort((a, b) => a - b))
    expect(bars[0].h).toBeGreaterThan(bars[2].h)
  })
})

describe("board wiring", () => {
  const ROOT = process.cwd()
  it("PatternBoard renders PatternCardMedia on every card", () => {
    const src = fs.readFileSync(path.join(ROOT, "components/truth-lens/shared.tsx"), "utf8")
    const board = src.slice(src.indexOf("export function PatternBoard"), src.indexOf("// ---------------------------------------------------------------- case song"))
    expect(board).toContain("<PatternCardMedia api={api} card={card} />")
    expect(src).toContain('from "@/lib/truth-lens/pattern-tone"')
  })
  it("patterns route exposes glyph_file / tone_file only for files inside the resonance dir", () => {
    const src = fs.readFileSync(path.join(ROOT, "app/api/truth-lens/patterns/route.ts"), "utf8")
    expect(src).toContain("glyph_file: mediaUnder(dir, card.glyph_rel)")
    expect(src).toContain("tone_file: mediaUnder(dir, card.tone_rel)")
    expect(src).toMatch(/rel\.includes\("\.\."\)/)
  })
  it("resonance engine records tone partials on each card", () => {
    const py = fs.readFileSync(path.join(ROOT, "scripts/truth-lens/resonance.py"), "utf8")
    expect(py).toContain('"tone": {"partials": anchors.tone_partials(e["spiral"]["magnitude"])')
  })
})
