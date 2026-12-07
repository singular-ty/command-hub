/**
 * AURORA BLACK add-only guard: every page, API route, lib module and sidebar nav href present in the
 * pre-rebuild snapshot (tests/fixtures/aurora-parity-baseline.json) must still exist.
 */
import { describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"

const ROOT = path.resolve(__dirname, "..")
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/aurora-parity-baseline.json"), "utf8")) as {
  pages: string[]
  apis: string[]
  modules: string[]
  nav: string[]
}

describe("AURORA BLACK parity (add-only)", () => {
  it("keeps every baseline page", () => {
    const missing = base.pages.filter((f) => !fs.existsSync(path.join(ROOT, f)))
    expect(missing).toEqual([])
    expect(base.pages.length).toBeGreaterThan(100)
  })
  it("keeps every baseline API route", () => {
    const missing = base.apis.filter((f) => !fs.existsSync(path.join(ROOT, f)))
    expect(missing).toEqual([])
    expect(base.apis.length).toBeGreaterThan(150)
  })
  it("keeps every baseline lib module", () => {
    const missing = base.modules.filter((m) => !fs.existsSync(path.join(ROOT, m)) && !["ts", "tsx"].some((e) => fs.existsSync(path.join(ROOT, `${m}.${e}`))))
    expect(missing).toEqual([])
  })
  it("keeps every baseline sidebar nav href", () => {
    const sidebar = fs.readFileSync(path.join(ROOT, "components/layout/sidebar.tsx"), "utf8")
    const has = (h: string) => sidebar.includes(`"${h}"`) || sidebar.includes(`'${h}'`)
    const redirects = ((base as any).navRedirects ?? {}) as Record<string, string>
    const nextCfg = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8")
    // a moved href counts only if next.config.mjs still redirects it to a nav href that exists
    const missing = base.nav.filter((h) => !has(h) && !(redirects[h] && has(redirects[h]) && nextCfg.includes(`source: "${h}", destination: "${redirects[h]}"`)))
    expect(missing).toEqual([])
  })
})
