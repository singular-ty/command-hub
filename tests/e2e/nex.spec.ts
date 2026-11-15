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
  await box.fill(text)
  await box.dispatchEvent("input")
  await expect(box).toHaveValue(text)
  const send = page.getByRole("button", { name: /send/i })
  await expect(send).toBeEnabled()
  const posted = page.waitForResponse((r) => r.url().includes("/api/nex") && r.request().method() === "POST", { timeout: 120_000 })
  await send.click()
  const res = await posted
  expect(res.ok(), `form POST /api/nex failed: ${res.status()}`).toBeTruthy()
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
