/**
 * /offsec/iky with iKy installed BY DEFAULT (docker-compose.iky.yml). Real backend only.
 * Uses ONLY the dummy selector testuser12345 inside a throwaway test scope.
 * Expects: backend panel "running" + compose-overlay chip, module board fed by the live /tasklist,
 * ladder strip turning green as the form is filled, and a real iKy result rendered in hub style
 * (for a non-existent account that is iKy's own "User not found" message, shown verbatim).
 * If iKy is down, the honest not-running panel must show the start command instead.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"

const DUMMY = "testuser12345"

test("/offsec/iky default install: running panel, module board, ladder strip, dummy-selector run", async ({ page }) => {
  const st = await api("/api/offsec/iky?op=status")
  expect(st.status).toBe(200)
  const iky = st.json.iky as { running: boolean }

  await page.goto("/offsec/iky")
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
    await expect(modal).toBeHidden()
  }
  await fillHubToken(page)
  await page.getByRole("button", { name: /refresh/i }).first().click()

  if (!iky.running) {
    await expect(page.getByTestId("iky-not-running")).toContainText(/iKy not (running|configured)/)
    await expect(page.getByTestId("iky-start-command")).toContainText(/hub-up\.sh|iky-native\.sh|just build/)
    await saveScreenshot(page, "iky-default-not-running")
    return
  }

  await expect(page.getByTestId("iky-backend")).toHaveAttribute("data-state", "running")
  await expect(page.getByTestId("iky-backend")).toContainText(/pinned f223ad5/)
  await expect(page.getByTestId("iky-module-board")).toBeVisible()
  await expect(page.locator('[data-testid="iky-module-board"] [data-module="github"]')).toHaveAttribute("data-state", "served")
  await expect(page.locator('[data-testid="iky-module-board"] [data-module="gitlab"]')).toHaveAttribute("data-state", "upstream-broken")
  await expect(page.locator('[data-testid="iky-ladder"] [data-stage="3"]')).toHaveAttribute("data-ok", "0")

  if (!st.json.stage1Enabled) {
    await expect(page.locator('[data-testid="iky-ladder"] [data-stage="1"]')).toHaveAttribute("data-ok", "0")
    await saveScreenshot(page, "iky-default-stage1-locked")
    return
  }

  const sc = await api("/api/offsec/scope", {
    method: "POST",
    body: JSON.stringify({
      action: "create",
      name: "e2e iky default-install (dummy selector)",
      authorizationRef: "internal test: dummy selector only",
      authorizedTargets: [DUMMY],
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
  await page.locator('[data-testid="iky-module-board"] [data-module="github"]').click()
  await expect(page.getByTestId("iky-module")).toHaveValue("github")
  await page.getByTestId("iky-selector").fill(DUMMY)
  await page.getByPlaceholder(`authorized under scope ${scopeId}`).fill(`authorized under scope ${scopeId}`)
  for (const s of ["1", "2", "3"]) await expect(page.locator(`[data-testid="iky-ladder"] [data-stage="${s}"]`)).toHaveAttribute("data-ok", "1")
  await saveScreenshot(page, "iky-default-ready")

  await page.getByRole("button", { name: /run iKy/i }).click()
  await expect(page.getByTestId("iky-result")).toBeVisible({ timeout: 150_000 })
  await expect(page.getByTestId("iky-result")).toContainText(DUMMY)
  await expect(page.getByTestId("iky-message").first()).toContainText(/User not found/i)
  await saveScreenshot(page, "iky-default-result")
})
