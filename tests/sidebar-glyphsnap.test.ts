import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(__dirname, "..")

describe("sidebar GlyphSnap link", () => {
  it("links GlyphSnap (AURORA BLACK: /signal/glyphsnap via the IA) and the page exists", () => {
    const src = fs.readFileSync(path.join(root, "lib/aurora/ia.ts"), "utf8")
    expect(src).toMatch(/href:\s*"\/signal\/glyphsnap"/)
    expect(fs.readFileSync(path.join(root, "components/layout/sidebar.tsx"), "utf8")).toContain("IA_SECTIONS")
    expect(fs.existsSync(path.join(root, "app/signal/glyphsnap/page.tsx"))).toBe(true)
  })
})
