/**
 * Visual regression + nav continuity for the operator-approved hub chrome.
 * Baselines are taken from the GB-76 shell on /, /docs, /echonexus, and the
 * retimed /companion after it inherited those tokens (GB-94).
 *
 * Requires the standard e2e env (E2E_BASE_URL, HUB_API_TOKEN) from `npm run test:e2e`.
 * Pixel baselines run only when E2E_VISUAL=1 (so default test:e2e does not fail without snapshots). Updating snapshots is a deliberate review step: `npx playwright test tests/e2e/visual-theme.spec.ts --update-snapshots`.
 */
import { expect, test, type Page } from "@playwright/test"

const PAGES = [
  { path: "/", name: "home" },
  { path: "/docs", name: "docs" },
  { path: "/echonexus", name: "echonexus" },
  { path: "/companion", name: "companion" },
] as const

const DESKTOP = { width: 1440, height: 900 }
const NARROW = { width: 768, height: 900 }

async function setTheme(page: Page, theme: "dark" | "light") {
  await page.addInitScript((mode) => {
    try {
      localStorage.setItem("hub-theme-mode", mode)
      localStorage.setItem("theme", mode)
    } catch {
      /* ignore */
    }
  }, theme)
}

async function applyThemeClass(page: Page, theme: "dark" | "light") {
  await page.evaluate((mode) => {
    const r = document.documentElement
    if (mode === "light") {
      r.classList.add("light")
      r.classList.remove("dark")
      r.dataset.theme = "light"
    } else {
      r.classList.add("dark")
      r.classList.remove("light")
      r.dataset.theme = "dark"
    }
  }, theme)
}

async function open(page: Page, path: string, theme: "dark" | "light") {
  await page.goto(path, { waitUntil: "domcontentloaded" })
  await applyThemeClass(page, theme)
  await page.locator(".hub-shell").waitFor({ state: "visible", timeout: 45_000 })
}

test.describe("hub visual theme", () => {
  for (const theme of ["dark", "light"] as const) {
    test.describe(theme, () => {
      test.use({ viewport: DESKTOP, colorScheme: theme })

      test.beforeEach(async ({ page }) => {
        await setTheme(page, theme)
      })

      for (const p of PAGES) {
        test(`${p.name} desktop ${theme}`, async ({ page }) => {
          await open(page, p.path, theme)
          await expect(page.locator(".hub-shell")).toBeVisible()
          await expect(page.locator(".hub-sidebar-body, aside").first()).toBeVisible()
          await expect(page.locator(".hub-shell-main")).toBeVisible()
          if (process.env.E2E_VISUAL === "1") {
            await expect(page).toHaveScreenshot(`${p.name}-desktop-${theme}.png`, {
              animations: "disabled",
              fullPage: false,
              maxDiffPixelRatio: 0.03,
            })
          }
        })
      }

      test(`nav continuity across modules (${theme})`, async ({ page }) => {
        const sidebarWidths: number[] = []
        const inks: string[] = []
        for (const p of PAGES) {
          await open(page, p.path, theme)
          const shell = page.locator(".hub-shell")
          await expect(shell).toBeVisible()
          const sidebar = page.locator(".hub-sidebar-body").first()
          await expect(sidebar).toBeVisible()
          const box = await sidebar.boundingBox()
          expect(box?.width ?? 0, `${p.name} sidebar width`).toBeGreaterThan(40)
          sidebarWidths.push(box!.width)
          const ink = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ghost-ink").trim())
          inks.push(ink)
        }
        // Sidebar width should be stable across module pages at the same viewport.
        const max = Math.max(...sidebarWidths)
        const min = Math.min(...sidebarWidths)
        expect(max - min, `sidebar widths ${sidebarWidths.join(",")}`).toBeLessThan(8)
        expect(new Set(inks).size, `--ghost-ink should be the same token on every page: ${inks.join(" | ")}`).toBe(1)
      })

      test(`companion inherits ghost tokens (${theme})`, async ({ page }) => {
        await open(page, "/", theme)
        const home = await page.evaluate(() => {
          const s = getComputedStyle(document.documentElement)
          return {
            bg: s.getPropertyValue("--ghost-bg").trim(),
            ink: s.getPropertyValue("--ghost-ink").trim(),
            accent: s.getPropertyValue("--ghost-accent").trim(),
          }
        })
        await open(page, "/companion", theme)
        const cai = await page.evaluate(() => {
          const el = document.querySelector(".cai") as HTMLElement | null
          const s = el ? getComputedStyle(el) : getComputedStyle(document.documentElement)
          return {
            bg: s.getPropertyValue("--cai-bg").trim() || s.getPropertyValue("--ghost-bg").trim(),
            ink: s.getPropertyValue("--cai-ink").trim() || s.getPropertyValue("--ghost-ink").trim(),
            accent: s.getPropertyValue("--cai-accent").trim() || s.getPropertyValue("--ghost-accent").trim(),
            radius: el ? getComputedStyle(el.querySelector(".cai-card") ?? el).borderRadius : "",
          }
        })
        expect(cai.bg).toBe(home.bg)
        expect(cai.ink).toBe(home.ink)
        expect(cai.accent).toBe(home.accent)
        expect(cai.accent).not.toMatch(/#8fd3c7|#a78bfa/i)
        // Sharp hub corners, not 10px chatbot cards.
        if (cai.radius) expect(Number.parseFloat(cai.radius)).toBeLessThanOrEqual(3)
        await expect(page.locator(".cai")).toBeVisible()
        await expect(page.getByLabel("Message")).toBeVisible()
        await expect(page.getByLabel("Model")).toBeVisible()
      })
    })
  }

  test.describe("narrow", () => {
    test.use({ viewport: NARROW, colorScheme: "dark" })
    test.beforeEach(async ({ page }) => {
      await setTheme(page, "dark")
    })
    for (const p of PAGES) {
      test(`${p.name} narrow dark`, async ({ page }) => {
        await open(page, p.path, "dark")
        await expect(page.locator(".hub-shell")).toBeVisible()
        if (process.env.E2E_VISUAL === "1") {
          await expect(page).toHaveScreenshot(`${p.name}-narrow-dark.png`, {
            animations: "disabled",
            fullPage: false,
            maxDiffPixelRatio: 0.04,
          })
        }
      })
    }
  })
})
