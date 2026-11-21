/**
 * music21 path of the tone layer. The unavailable paths always run; the agreement test runs only
 * when SYMTRAIN_PYTHON has music21 importable (skipped otherwise — never faked).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import { spawnSync } from "node:child_process"
import { analyzeWithMusic21 } from "@/lib/sigil-channel/encoding/music21"
import { qualityFromMusic21 } from "@/lib/sigil-channel/encoding/affect"
import { classify } from "@/lib/sigil-channel/encoding/tone"

const PY = process.env.SYMTRAIN_PYTHON?.trim()
const hasMusic21 = Boolean(PY) && spawnSync(PY!, ["-c", "import music21"], { encoding: "utf8" }).status === 0

describe("music21 analysis", () => {
  it("is honestly unavailable without SYMTRAIN_PYTHON", async () => {
    const r = await analyzeWithMusic21([60, 64, 67], {})
    expect(r.available).toBe(false)
    if (!r.available) expect(r.reason).toMatch(/SYMTRAIN_PYTHON is not set/)
  })

  it("is honestly unavailable when the interpreter does not exist", async () => {
    const r = await analyzeWithMusic21([60, 64, 67], { SYMTRAIN_PYTHON: "/nonexistent/python" })
    expect(r.available).toBe(false)
  })

  it.skipIf(!hasMusic21)("agrees with the TS interval classifier on every mapped chord (real music21)", async () => {
    const chords = [
      [60, 64, 67],
      [60, 63, 67],
      [60, 63, 66],
      [60, 64, 68],
      [60, 64, 67, 70],
      [60, 64, 67, 71],
      [60, 63, 67, 70],
      [60, 63, 66, 70],
      [60, 63, 66, 69],
      [64, 67, 72],
    ]
    for (const midi of chords) {
      const r = await analyzeWithMusic21(midi, { SYMTRAIN_PYTHON: PY })
      expect(r.available, JSON.stringify(r)).toBe(true)
      if (!r.available) continue
      expect(qualityFromMusic21(r.commonName), `${midi} -> ${r.commonName}`).toBe(classify(midi).quality)
    }
    const maj = await analyzeWithMusic21([60, 64, 67], { SYMTRAIN_PYTHON: PY })
    expect(maj.available && maj.isConsonant).toBe(true)
    expect(maj.available && maj.root).toBe("C")
  }, 120_000)
})
