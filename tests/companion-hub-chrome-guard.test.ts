import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/** /companion and /intelligence/hunter must use hub chrome only (docs/DESIGN_SYSTEM.md). Additive guard. */
const ROOT = path.resolve(__dirname, "..")
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
const COMPANION = ["CompanionChat.tsx", "CompanionOps.tsx", "CompanionAddins.tsx", "ModelsBridges.tsx", "markdown.tsx", "Orb.tsx", "HarmonicSigil.tsx"].map((f) => `components/companion-ai/${f}`)
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{FF0B}]/u

describe("companion + hunter hub chrome", () => {
  it("companion components use the hub icon layer, not raw lucide-react", () => {
    for (const f of [...COMPANION, "app/companion/page.tsx", "app/intelligence/hunter/page.tsx"]) {
      expect(read(f), f).not.toMatch(/from\s+["']lucide-react["']/)
    }
    expect(read("components/companion-ai/CompanionChat.tsx")).toMatch(/@\/components\/ui\/icons/)
  })
  it("companion icons are 14-18px", () => {
    for (const f of COMPANION) {
      for (const m of read(f).matchAll(/Icon size=\{(\d+)\}/g)) expect(Number(m[1]), f).toBeGreaterThanOrEqual(14)
    }
  })
  it("no bespoke bubble / composer / button chrome and no emoji", () => {
    const css = read("components/companion-ai/companion.css")
    expect(css).not.toMatch(/\.cai-(bubble|composer|btn|chip|card|select|toggle|input|avatar|thread)\b/)
    for (const f of COMPANION) {
      const src = read(f)
      expect(src, f).not.toMatch(/\bcai-(bubble|composer|btn|chip|card|select|toggle|inputwrap|avatar|thread)\b/)
      expect(src, f).not.toMatch(EMOJI)
    }
  })
  it("hunter routes through HubModuleShell without a page-local palette", () => {
    const src = read("app/intelligence/hunter/page.tsx")
    expect(src).toMatch(/@\/components\/layout\/hub-module-shell/)
    expect(src).not.toMatch(/#05070d|cyan-|blue-/)
  })
})
