/**
 * /nex must show a real local-model reply and route trace after a turn sent through the page form.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, pageText, saveScreenshot } from "./helpers"

test("/nex form sends a turn and shows a real model reply and route trace", async ({ page }) => {
  const marker = `E2E-NEX-${Date.now()}`
  const text = `${marker}: In one short sentence, confirm you received this local-only request.`

  await page.goto("/nex")
  await expect(page.getByRole("heading", { name: /agent loop/i })).toBeVisible({ timeout: 45_000 })
  await fillHubToken(page)
  const box = page.getByPlaceholder("Ask NEX. Default privacy is local-only.")
  await box.click()
  // fill() can set the DOM value without React onChange on this controlled textarea, which leaves Send disabled.
  await box.pressSequentially(text, { delay: 5 })
  await expect(page.getByRole("button", { name: /send/i })).toBeEnabled()
  await page.getByRole("button", { name: /send/i }).click()
  // The operator text stays in the textarea until the POST finishes; do not treat that as a transcript hit.
  await expect(box).toHaveValue("", { timeout: 120_000 })
  const article = page.locator("article").filter({ hasText: marker })
  await expect(article).toBeVisible({ timeout: 30_000 })
  await expect(article.getByText(/^NEX:/)).toBeVisible()
  const reply = (await article.locator("p").filter({ hasText: /^NEX:/ }).innerText()).replace(/^NEX:\s*/, "").trim()
  expect(reply.length, "model reply on the page was empty").toBeGreaterThan(0)
  expect(reply).not.toMatch(/^unauthorized$/i)

  const body = await pageText(page)
  expect(body).toContain(marker)
  expect(body).toContain(reply)
  expect(body).toMatch(/route:/i)
  expect(body).toMatch(/provenance:/i)
  expect(body).toMatch(/private/i)
  expect(body.toLowerCase()).toMatch(/routed_local/)

  // Cross-check the live transcript API (GET is an unauthenticated status read).
  const listed = await api("/api/nex?limit=50")
  expect(listed.status).toBe(200)
  const turns = (listed.json.turns as Array<{ request?: { text?: string }; reply?: string; model?: { name?: string | null }; route?: { requestId?: string; outcome?: string } }>) ?? []
  const turn = turns.find((t) => t.request?.text?.includes(marker))
  expect(turn, "transcript API must contain the form-submitted turn").toBeTruthy()
  expect((turn?.reply ?? "").trim()).toBe(reply)
  if (turn?.model?.name) expect(body.toLowerCase()).toContain(turn.model.name.toLowerCase())
  if (turn?.route?.requestId) expect(body).toContain(turn.route.requestId)
  if (turn?.route?.outcome) expect(body.toLowerCase()).toContain(turn.route.outcome.toLowerCase())

  await saveScreenshot(page, "nex")
})
