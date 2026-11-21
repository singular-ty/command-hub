/**
 * /offsec/iky browser e2e against the REAL local iKy backend (IKY_API_URL, default 127.0.0.1:5000).
 * If iKy is up: scope + attestation → real github lookup of the operator's own account (s3v3nlabs)
 * → hub-styled graph/profile/timeline. If iKy is down: the page must show "iKy not running".
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import { api, fillHubToken, saveScreenshot } from "./helpers"

/** The hub scrolls inside <main>, so full-page shots clip results; capture the result panel itself. */
async function shotResult(page: import("@playwright/test").Page, name: string): Promise<void> {
  const dir = process.env.E2E_SCREENSHOT_DIR?.trim() || path.join(process.cwd(), "test-results", "screenshots")
  fs.mkdirSync(dir, { recursive: true })
  const el = page.getByTestId("iky-result")
  await el.scrollIntoViewIfNeeded()
  await el.screenshot({ path: path.join(dir, `${name}.png`) })
}

const SELF = process.env.E2E_IKY_SELECTOR?.trim() || "s3v3nlabs"

test("/offsec/iky: token-gated proxy, legal ladder, real iKy run or honest not-running state", async ({ page }) => {
  const unauth = await api("/api/offsec/iky?op=status", { token: false })
  expect(unauth.status).toBe(401)

  const st = await api("/api/offsec/iky?op=status")
  expect(st.status).toBe(200)
  const iky = st.json.iky as { running: boolean }

  await page.goto("/offsec/iky")
  // Offsec first-use legal acknowledgement (shared modal) must be accepted like an operator would.
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
    await expect(modal).toBeHidden()
  }
  await expect(page.getByTestId("iky-legal")).toContainText(/Lawful, authorized OSINT only/)
  await expect(page.getByTestId("iky-credit")).toContainText(/kennbroorg/)
  await fillHubToken(page)

  if (!iky.running) {
    await expect(page.getByTestId("iky-not-running")).toContainText(/iKy not running/)
    await saveScreenshot(page, "iky-not-running")
    return
  }
  await expect(page.getByTestId("iky-backend")).toContainText(/iKy backend running/)
  if (!st.json.stage1Enabled) {
    // Hub started without IKY_OSINT_ENABLED=1: the ladder must say so, and no run is possible.
    await expect(page.getByTestId("iky-legal")).toContainText(/Stage 1 is LOCKED/)
    await saveScreenshot(page, "iky-stage1-locked")
    return
  }

  const sc = await api("/api/offsec/scope", {
    method: "POST",
    body: JSON.stringify({
      action: "create",
      name: "e2e self OSINT",
      authorizationRef: "operator-owned account",
      authorizedTargets: [SELF],
      operatorIdentity: "e2e",
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    }),
  })
  expect(sc.status).toBe(200)
  const scopeId = (sc.json.scope as { id: string }).id
  expect((await api("/api/offsec/scope", { method: "POST", body: JSON.stringify({ action: "activate", id: scopeId }) })).status).toBe(200)

  await page.getByRole("button", { name: /refresh/i }).first().click()
  await page.getByTestId("iky-scope").selectOption(scopeId)
  await page.getByPlaceholder(`authorized under scope ${scopeId}`).fill(`authorized under scope ${scopeId}`)
  await page.getByTestId("iky-module").selectOption("github")
  await page.getByTestId("iky-selector").fill(SELF)
  await saveScreenshot(page, "iky-ready")
  await page.getByRole("button", { name: /run iKy/i }).click()
  await page.setViewportSize({ width: 1440, height: 2400 })

  await expect(page.getByTestId("iky-result")).toBeVisible({ timeout: 150_000 })
  await expect(page.getByTestId("iky-graph")).toBeVisible()
  await expect(page.getByTestId("iky-result")).toContainText(SELF)
  await shotResult(page, "iky-graph")
  await page.getByRole("button", { name: /^profile$/ }).click()
  await expect(page.getByTestId("iky-profile")).toContainText(/Github/i)
  await shotResult(page, "iky-profile")
  await page.getByRole("button", { name: /^timeline$/ }).click()
  await expect(page.getByTestId("iky-timeline")).toContainText(/Github : /)
  await shotResult(page, "iky-timeline")
})
