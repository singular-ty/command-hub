/**
 * /echopulse and /intelligence/kepler/engine in a real browser:
 * upload a public sample, read the computed observation back, load the Tumbleweed
 * dataset, and confirm the IndexedDB cache survives a reload.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import path from "node:path"
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"

const DTMF = path.join(process.cwd(), "tests", "fixtures", "echopulse", "dtmf9.wav")
const DTMF_SHA = "849500a2a3cb02301ee65f3525fce7a8194b0901df2b97dad78f7d7860cf9348"

test("/echopulse analyzes a public WAV and shows the computed observation", async ({ page }) => {
  const unauth = await api("/api/echopulse?action=events", { token: false })
  expect(unauth.status).toBe(401)

  await page.goto("/echopulse")
  await fillHubToken(page)
  await page.locator('input[type="file"]').first().setInputFiles(DTMF)
  await page.getByRole("button", { name: /ingest \+ analyze/i }).click()
  await expect(page.locator("main")).toContainText("dtmf:9", { timeout: 60_000 })
  await expect(page.locator("main")).toContainText(DTMF_SHA)
  await expect(page.locator("main")).toContainText("confidence: not computed")

  const { json } = await api("/api/echopulse?action=events")
  const events = (json.events as Array<{ provenance: { sha256: string }; classification: { label: string } }>) ?? []
  expect(events.some((e) => e.provenance.sha256 === DTMF_SHA && e.classification.label === "dtmf:9")).toBe(true)
  await saveScreenshot(page, "echopulse")
})

test("/intelligence/kepler/engine loads Tumbleweed and caches it in IndexedDB", async ({ page }) => {
  const { status, json } = await api("/api/kepler-engine?action=tumbleweed")
  expect(status).toBe(200)
  const total = ((json.graph as { entities: unknown[] }).entities ?? []).length
  const rels = ((json.graph as { relationships: unknown[] }).relationships ?? []).length
  expect(total).toBeGreaterThan(500)
  expect(rels).toBeGreaterThan(0)

  await page.goto("/intelligence/kepler/engine")
  await fillHubToken(page)
  await page.getByRole("button", { name: /load operation tumbleweed/i }).click()
  await expect(page.getByRole("button", { name: new RegExp(`^all ${total}$`) })).toBeVisible({ timeout: 90_000 })
  await expect(page.locator("main")).toContainText(/cached kg-/, { timeout: 120_000 })
  await expect(page.locator("main")).toContainText(`${rels} relationships`)
  await expect(page.locator("main")).toContainText(/mentions in \d+ sources \(corpus\)/)
  await expect(page.locator("main")).not.toContainText("OBSERVED")
  await saveScreenshot(page, "kepler-engine-tumbleweed")

  await page.reload()
  await expect(page.locator("main")).toContainText(new RegExp(`last cached graph: .* \\(${total} entities\\)`), { timeout: 45_000 })
})
