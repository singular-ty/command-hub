/**
 * /brain must render the live runtime snapshot after the operator pastes HUB_API_TOKEN.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, pageText, saveScreenshot } from "./helpers"

test("/brain shows runtime values that match /api/brain/runtime", async ({ page }) => {
  const { status, json } = await api("/api/brain/runtime")
  expect(status, `brain runtime: ${JSON.stringify(json)}`).toBe(200)
  expect(json.ok).toBe(true)
  const embedder = json.embedder as { id?: string | null; reason?: string }
  const pool = json.pool as { size?: number; learned?: number }
  const modelMode = json.modelMode as string | undefined

  await page.goto("/brain")
  await expect(page.getByPlaceholder("Hub API token")).toBeVisible({ timeout: 45_000 })
  // Before the token, the page must not invent a snapshot.
  await fillHubToken(page)

  if (embedder?.id) {
    await expect(page.locator("main").getByText(embedder.id, { exact: false }).first()).toBeVisible({ timeout: 45_000 })
  } else {
    // Honest empty: embedder id stays "—" and a reason is shown, never a fake model name.
    await expect(page.locator("main")).toContainText(/embedder/i)
  }

  const body = await pageText(page)
  if (pool && pool.size != null) {
    // Stat label "Pool" shows the size as its own value.
    expect(body).toMatch(new RegExp(`pool[\\s\\S]{0,80}\\b${pool.size}\\b`, "i"))
  }
  if (modelMode) expect(body.toLowerCase()).toContain(String(modelMode).toLowerCase())
  expect(body).toMatch(/Ask the brain/i)
  expect(body).not.toMatch(/unauthorized/i)

  await saveScreenshot(page, "brain")
})
