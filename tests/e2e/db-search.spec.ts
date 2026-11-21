/**
 * /intelligence/db-search browser e2e.
 * Uploads a real JSON doc, runs JSONPath, and checks the SQL "no DB configured"
 * honest state (unless DB_SEARCH_SQLITE_PATH is set for the e2e hub).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"

test("/intelligence/db-search: token gate, JSON upload+query, honest SQL state", async ({ page }) => {
  const unauth = await api("/api/db-search/status", { token: false })
  expect(unauth.status).toBe(401)

  await page.goto("/intelligence/db-search")
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
    await expect(modal).toBeHidden()
  }

  await expect(page.getByTestId("db-search-legal")).toContainText(/Read-only operator console/)
  await fillHubToken(page)
  await page.getByRole("button", { name: /refresh/i }).first().click()
  await expect(page.getByTestId("db-search-status")).toContainText(/DB Search status|json docs/i, { timeout: 30_000 })

  // Upload via API (more reliable than file chooser in headless), then refresh UI
  const up = await api("/api/db-search/json", {
    method: "POST",
    body: JSON.stringify({
      action: "upload",
      name: "e2e-sample.json",
      json: { users: [{ email: "e2e@example.com", role: "tester" }] },
    }),
  })
  expect(up.status).toBe(200)
  const docId = (up.json.meta as { id: string }).id

  await page.getByRole("button", { name: /refresh/i }).first().click()
  await page.getByTestId("db-search-tab-json").click()
  await page.getByTestId("db-search-doc").selectOption(docId)
  await page.getByTestId("db-search-expr").fill("$.users[*].email")
  await page.getByTestId("db-search-run-json").click()
  await expect(page.getByTestId("db-search-json-out")).toContainText("e2e@example.com", { timeout: 30_000 })
  await saveScreenshot(page, "db-search-json")

  await page.getByTestId("db-search-tab-sql").click()
  // Either shows unconfigured banner, or runs if a DB is configured on the e2e hub.
  const banner = page.getByTestId("db-search-sql-unconfigured")
  const hasBanner = await banner.isVisible().catch(() => false)
  await page.getByTestId("db-search-sql-text").fill("SELECT 1 AS ok")
  await page.getByTestId("db-search-run-sql").click()
  if (hasBanner) {
    await expect(page.getByTestId("db-search-sql-out")).toContainText(/no_db_configured/, { timeout: 30_000 })
  } else {
    await expect(page.getByTestId("db-search-sql-out")).toContainText(/"ok": true|"rowCount"/, { timeout: 30_000 })
  }
  await saveScreenshot(page, "db-search-sql")

  // cleanup
  await api("/api/db-search/json", { method: "POST", body: JSON.stringify({ action: "delete", id: docId }) })
})
