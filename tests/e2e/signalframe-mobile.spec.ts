/**
 * /signalframe mobile stacked layout — measured against a real narrow viewport.
 * Uses the existing Playwright e2e harness (`npm run test:e2e`).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { saveScreenshot } from "./helpers"

test.describe("signalframe mobile stacked workspace", () => {
  test.use({ viewport: { width: 390, height: 844 } }) // iPhone 12-class

  test("workspace enters stacked mode and frames stay within workspace width", async ({ page }) => {
    await page.goto("/signalframe")
    const root = page.locator("[data-layout-mode]")
    await expect(root).toBeVisible({ timeout: 45_000 })
    await expect(root).toHaveAttribute("data-layout-mode", "stacked")
    await expect(root).toHaveAttribute("data-device-type", "mobile")

    const neu = page.getByRole("button", { name: /^New$/i }).first()
    await expect(neu).toBeVisible({ timeout: 45_000 })
    await neu.click({ force: true })

    const area = page.locator("[data-workspace-area]")
    const frame = page.locator('[data-layout-mode="stacked"][data-frame-id]').first()
    await expect(frame).toBeVisible({ timeout: 45_000 })

    const areaBox = await area.boundingBox()
    const box = await frame.boundingBox()
    expect(areaBox).toBeTruthy()
    expect(box).toBeTruthy()
    // Frame lives inside the workspace area (1px tolerance for subpixel layout).
    expect(box!.x).toBeGreaterThanOrEqual(areaBox!.x - 1)
    expect(box!.x + box!.width).toBeLessThanOrEqual(areaBox!.x + areaBox!.width + 1)
    expect(box!.width).toBeLessThanOrEqual(areaBox!.width + 1)

    // Workspace itself must not be wider than the viewport (no horizontal page overflow).
    expect(areaBox!.width).toBeLessThanOrEqual(390 + 1)

    await expect(frame.locator(".cursor-nw-resize, .cursor-se-resize")).toHaveCount(0)

    await saveScreenshot(page, "signalframe-mobile-stacked")
  })

  test("desktop viewport stays in free layout mode", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto("/signalframe")
    const root = page.locator("[data-layout-mode]")
    await expect(root).toBeVisible({ timeout: 45_000 })
    await expect(root).toHaveAttribute("data-layout-mode", "free")
    await expect(root).toHaveAttribute("data-device-type", "desktop")
  })
})
