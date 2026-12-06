/**
 * Capture before screenshots of /companion vs themed pages.
 * Usage: E2E_BASE_URL=http://127.0.0.1:3100 OUT=/path/to/dir node scripts/gb94-before-shots.mjs
 */
import { chromium } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"

const base = (process.env.E2E_BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "")
const out = process.env.OUT || "/tmp/companion-shots-before"
fs.mkdirSync(out, { recursive: true })
const pages = ["/", "/docs", "/echonexus", "/companion"]

const browser = await chromium.launch({ headless: true })
for (const theme of ["dark", "light"]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme })
  const page = await context.newPage()
  await page.addInitScript((mode) => {
    try { localStorage.setItem("hub-theme-mode", mode); localStorage.setItem("theme", mode) } catch {}
  }, theme)
  for (const p of pages) {
    const name = (p === "/" ? "home" : p.slice(1).replace(/\//g, "-")) + `-desktop-${theme}.png`
    try {
      const res = await page.goto(base + p, { waitUntil: "domcontentloaded", timeout: 30_000 })
      await page.evaluate((mode) => {
        const r = document.documentElement
        if (mode === "light") { r.classList.add("light"); r.classList.remove("dark"); r.dataset.theme = "light" }
        else { r.classList.add("dark"); r.classList.remove("light"); r.dataset.theme = "dark" }
      }, theme)
      await page.waitForTimeout(800)
      await page.screenshot({ path: path.join(out, name), fullPage: false })
      console.log("OK", res?.status(), name)
    } catch (e) {
      console.error("FAIL", p, theme, e.message || e)
    }
  }
  await context.close()
}
await browser.close()
console.log("wrote", out)
