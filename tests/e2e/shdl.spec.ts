/**
 * /shdl must render the live SHDL snapshot after the operator pastes HUB_API_TOKEN.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, pageText, saveScreenshot } from "./helpers"

test("/shdl shows measured SHDL values that match /api/shdl", async ({ page }) => {
  const { status, json } = await api("/api/shdl")
  expect(status, `shdl snapshot: ${JSON.stringify(json)}`).toBe(200)
  expect(json.ok).toBe(true)
  const embedder = json.embedder as { id?: string; kind?: string }
  const ham6 = json.ham6 as { status?: string; measuredAxes?: number; maxAxis?: string | null }
  const lanes = (json.lanes as Array<{ id: string }>) ?? []
  const modelMode = json.modelMode as string | undefined

  await page.goto("/shdl")
  await expect(page.getByPlaceholder("Hub API token")).toBeVisible({ timeout: 45_000 })
  await fillHubToken(page)

  if (embedder?.id) {
    await expect(page.locator("main").getByText(embedder.id, { exact: false }).first()).toBeVisible({ timeout: 45_000 })
  }
  const body = await pageText(page)
  if (ham6?.status) expect(body).toContain(ham6.status)
  if (ham6?.measuredAxes != null) expect(body).toContain(`measured ${ham6.measuredAxes}/6`)
  if (modelMode) expect(body).toContain(modelMode)
  for (const lane of lanes.slice(0, 8)) {
    expect(body, `lane ${lane.id} must be listed`).toContain(lane.id)
  }
  expect(body).not.toMatch(/unauthorized/i)
  // Unmeasured axes must stay labelled, not filled in.
  if (ham6 && (ham6.measuredAxes ?? 0) < 6) {
    expect(body.toLowerCase()).toMatch(/not measured/)
  }

  await saveScreenshot(page, "shdl")
})
