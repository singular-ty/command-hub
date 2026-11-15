import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(__dirname, "..")

describe("sidebar GlyphSnap link", () => {
  it("links /glyphsnap and the page exists", () => {
    const src = fs.readFileSync(path.join(root, "components/layout/sidebar.tsx"), "utf8")
    expect(src).toMatch(/href:\s*"\/glyphsnap"/)
    expect(fs.existsSync(path.join(root, "app/glyphsnap/page.tsx"))).toBe(true)
  })
})
