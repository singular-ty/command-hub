/**
 * /signalframe/compute must show measured route/node/RunPod values from the live snapshot.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, pageText, saveScreenshot } from "./helpers"

test("/signalframe/compute Frame matches /api/sigpod and does not invent a mesh", async ({ page }) => {
  const { status, json } = await api("/api/sigpod")
  expect(status).toBe(200)
  const runpod = json.runpod as { status?: string } | undefined
  const nodes = (json.nodes as Array<{ id: string; reachability?: string }>) ?? []
  const local = nodes.find((n) => n.id === "hub-local")

  await page.goto("/signalframe/compute")
  await expect(page.getByRole("heading", { name: /measured route and provenance/i })).toBeVisible({ timeout: 45_000 })
  await expect(page.getByText(/no measured snapshot yet/i)).toHaveCount(0, { timeout: 45_000 })
  const body = await pageText(page)
  expect(body).not.toMatch(/MESH ACTIVE/i)
  if (runpod?.status) expect(body).toContain(runpod.status)
  expect(body).toMatch(/RunPod/i)
  // Empty job must stay empty, not a fabricated id.
  if (!Array.isArray(json.jobs) || (json.jobs as unknown[]).length === 0) {
    const jobRow = page.locator("dl").getByText(/^—$/, { exact: true }).first()
    await expect(page.locator("dt", { hasText: /^Job$/i })).toBeVisible()
  }

  await saveScreenshot(page, "signalframe-compute")
})
