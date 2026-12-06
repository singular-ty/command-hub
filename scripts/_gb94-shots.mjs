import { chromium } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"

const base = (process.env.E2E_BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "")
const out = process.env.OUT || "/tmp/companion-shots"
const chrome = process.env.CHROME || "/home/s3v3n/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
fs.mkdirSync(out, { recursive: true })
const pages = [
  ["/", "home"],
  ["/docs", "docs"],
  ["/echonexus", "echonexus"],
  ["/companion", "companion"],
]
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
})
async function capture(theme, viewport, suffix) {
  const context = await browser.newContext({ viewport, colorScheme: theme })
  const page = await context.newPage()
  await page.addInitScript((mode) => {
    try { localStorage.setItem("hub-theme-mode", mode); localStorage.setItem("theme", mode) } catch {}
  }, theme)
  for (const [route, name] of pages) {
    const file = `${name}-${suffix}-${theme}.png`
    try {
      const res = await page.goto(base + route, { waitUntil: "domcontentloaded", timeout: 90_000 })
      await page.evaluate((mode) => {
        const r = document.documentElement
        if (mode === "light") { r.classList.add("light"); r.classList.remove("dark"); r.dataset.theme = "light" }
        else { r.classList.add("dark"); r.classList.remove("light"); r.dataset.theme = "dark" }
      }, theme)
      await page.waitForTimeout(1200)
      await page.screenshot({ path: path.join(out, file), fullPage: false })
      console.log("OK", res?.status(), file)
    } catch (e) {
      console.error("FAIL", route, theme, e.message || e)
    }
  }
  await context.close()
}
await capture("dark", { width: 1440, height: 900 }, "desktop")
await capture("light", { width: 1440, height: 900 }, "desktop")
await capture("dark", { width: 768, height: 900 }, "narrow")
await browser.close()
console.log("wrote", out)
