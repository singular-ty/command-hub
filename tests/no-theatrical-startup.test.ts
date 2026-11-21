/**
 * Module-level theatrical console.log / auto-run side effects must not fire at import.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"

const ROOT = path.resolve(__dirname, "..")
const FILES = [
  "lib/consciousness/v0-bridge.ts",
  "lib/consciousness/anti-suppression-defense.ts",
  "lib/consciousness/water-flow-defense.ts",
  "lib/consciousness/suppression-metamorphosis.ts",
  "lib/consciousness/symbolic-grammar.ts",
]

describe("no theatrical startup", () => {
  it("has no module-level console.log after the last export in consciousness bootstrap files", () => {
    for (const rel of FILES) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8")
      // Strip block comments then look for a console.log that is not indented inside a method
      // (top-level statements start at column 0).
      const topLevel = src
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .split("\n")
        .filter((l) => /^console\.log\(/.test(l))
      expect(topLevel, rel).toEqual([])
    }
  })

  it("does not auto-run shadow reclamation at import", () => {
    const src = fs.readFileSync(path.join(ROOT, "lib/consciousness/symbolic-grammar.ts"), "utf8")
    expect(src).not.toMatch(/processShadowReclamation\(shadowCommand\)/)
    expect(src).not.toMatch(/SHADOW RECLAMATION ANALYSIS/)
  })
})
