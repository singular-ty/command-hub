/**
 * AURORA BLACK parity guard (restructure, t1747u). Nothing from the pre-rebuild baseline may be LOST:
 * every baseline page either still exists or redirects (config/aurora/route-map.json / next.config.mjs) to an
 * existing page; merged pages keep the original page as a tab view; every baseline API route and lib module
 * still exists; every baseline nav href is in the IA (lib/aurora/ia.ts) or redirects to a page that is.
 */
import { describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"
import { IA_SECTIONS, iaHrefs } from "@/lib/aurora/ia"

const ROOT = path.resolve(__dirname, "..")
/** User-ordered removals (t1756u): recorded exceptions, not parity failures. */
const userRemoved = JSON.parse(fs.readFileSync(path.join(ROOT, "config/aurora/user-removed.json"), "utf8")) as {
  pages: string[]
  apis: string[]
  modules: string[]
  nav: string[]
}
const removedPages = new Set(userRemoved.pages)
const removedApis = new Set(userRemoved.apis)
const removedModules = new Set(userRemoved.modules)
const base = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/aurora-parity-baseline.json"), "utf8")) as {
  pages: string[]
  apis: string[]
  modules: string[]
  nav: string[]
}
type Merge = { title: string; tabs: { id: string; label: string; from: string; view: string }[] }
const map = JSON.parse(fs.readFileSync(path.join(ROOT, "config/aurora/route-map.json"), "utf8")) as {
  redirects: { source: string; destination: string }[]
  merges: Record<string, Merge>
}
const nextCfg = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8")
const redirects: Record<string, string> = Object.fromEntries([
  ...[...nextCfg.matchAll(/source:\s*"([^"]+)",\s*destination:\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]),
  ...map.redirects.map((r) => [r.source, r.destination]),
])
const strip = (h: string) => h.split(/[?#]/)[0] || "/"
const toRoute = (f: string) =>
  "/" + f.replace(/^app\//, "").replace(/\/?page\.(tsx|ts|jsx|js)$/, "").split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/")
const pageExists = (route: string) => {
  const dir = path.join(ROOT, "app", strip(route) === "/" ? "" : strip(route))
  if (fs.existsSync(path.join(dir, "page.tsx"))) return true
  // optional catch-all ([[...slug]]) serves the bare route too
  return fs.existsSync(dir) && fs.readdirSync(dir).some((d) => d.startsWith("[[...") && fs.existsSync(path.join(dir, d, "page.tsx")))
}
const tabOk = (dest: string) => {
  const m = dest.match(/^([^?#]+)\?tab=([\w-]+)/)
  if (!m) return true
  const merge = map.merges[m[1]]
  const tab = merge?.tabs.find((t) => t.id === m[2])
  return Boolean(tab && fs.existsSync(path.join(ROOT, tab.view)) && fs.readFileSync(path.join(ROOT, "app", m[1], "page.tsx"), "utf8").includes(`id: "${m[2]}"`))
}
const reachable = (route: string) => pageExists(route) || (Boolean(redirects[route]) && pageExists(redirects[route]) && tabOk(redirects[route]))

describe("AURORA BLACK parity (no functionality lost)", () => {
  it("every baseline page exists or redirects to an existing page / merged tab", () => {
    const lost = base.pages.filter((f) => !removedPages.has(f)).map(toRoute).filter((r) => !reachable(r))
    expect(lost).toEqual([])
    expect(base.pages.length).toBeGreaterThan(100)
  })
  it("every merged tab keeps the original page as a view file", () => {
    const missing = Object.values(map.merges).flatMap((m) => m.tabs).filter((t) => !fs.existsSync(path.join(ROOT, t.view)) || fs.statSync(path.join(ROOT, t.view)).size < 50)
    expect(missing).toEqual([])
  })
  it("keeps every baseline API route", () => {
    const missing = base.apis.filter((f) => !removedApis.has(f) && !fs.existsSync(path.join(ROOT, f)))
    expect(missing).toEqual([])
    expect(base.apis.length).toBeGreaterThan(150)
  })
  it("keeps every baseline lib module", () => {
    const missing = base.modules.filter((m) => !removedModules.has(m) && !fs.existsSync(path.join(ROOT, m)) && !["ts", "tsx"].some((e) => fs.existsSync(path.join(ROOT, `${m}.${e}`))))
    expect(missing).toEqual([])
  })
  it("every baseline nav href is in the IA or redirects to a reachable page", () => {
    const ia = new Set(iaHrefs().map(strip))
    const lost = base.nav.filter((h) => {
      const p = strip(h)
      if (ia.has(p)) return false
      const d = redirects[p]
      return !(d && pageExists(d) && tabOk(d) && (ia.has(strip(d)) || IA_SECTIONS.some((s) => s.links.some((l) => strip(l.href) === strip(d)))))
    })
    expect(lost).toEqual([])
  })
  it("every IA link points at a page that exists", () => {
    const dead = iaHrefs().filter((h) => !pageExists(h))
    expect(dead).toEqual([])
  })
  it("records user-ordered removals (t1756u) as explicit exceptions, not silent drops", () => {
    expect(userRemoved.pages).toContain("app/conscious-terminal/page.tsx")
    expect(userRemoved.apis).toContain("app/api/consciousness/v0/route.ts")
    expect(userRemoved.modules).toContain("lib/consciousness")
    // the exception itself must redirect so old links do not 404
    expect(reachable("/conscious-terminal")).toBe(true)
  })
  it("the nav is decluttered: at most 10 sections and 12 sidebar links per section", () => {
    expect(IA_SECTIONS.length).toBeLessThanOrEqual(10)
    for (const s of IA_SECTIONS) expect(s.links.filter((l) => l.primary).length).toBeLessThanOrEqual(12)
  })
})
