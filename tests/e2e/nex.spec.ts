/**
 * /nex must show a real local-model reply and route trace after an authenticated turn.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, pageText, saveScreenshot } from "./helpers"

test("/nex transcript shows a real model reply and route trace", async ({ page }) => {
  const marker = `E2E-NEX-${Date.now()}`
  const text = `${marker}: In one short sentence, confirm you received this local-only request.`

  const posted = await api("/api/nex", {
    method: "POST",
    body: JSON.stringify({ action: "turn", text, privacy: "local-only" }),
  })
  expect(posted.status, `NEX turn failed: ${JSON.stringify(posted.json)}`).toBe(200)
  const turn = posted.json.turn as {
    id?: string
    reply?: string | null
    error?: string | null
    routeClass?: string
    model?: { name?: string | null; runtime?: string | null; nodeId?: string | null }
    route?: { requestId?: string; outcome?: string; reason?: string }
    provenance?: { transport?: string | null; nodeId?: string | null }
  }
  expect(turn, "POST /api/nex must return a turn").toBeTruthy()
  const reply = (turn.reply ?? "").trim()
  expect(reply.length, `model reply was empty (error=${turn.error ?? "none"})`).toBeGreaterThan(0)
  expect(turn.routeClass).toBeTruthy()
  expect(turn.model?.name, "turn must name the routed local model").toBeTruthy()
  expect(turn.route?.requestId || turn.route?.outcome).toBeTruthy()

  await page.goto("/nex")
  await expect(page.getByRole("heading", { name: /agent loop/i })).toBeVisible()
  await expect(page.getByText(marker, { exact: false })).toBeVisible({ timeout: 45_000 })

  const body = await pageText(page)
  expect(body).toContain(marker)
  expect(body).toContain(reply)
  expect(body).toMatch(new RegExp(String(turn.routeClass), "i"))
  expect(body.toLowerCase()).toContain(String(turn.model?.name).toLowerCase())
  if (turn.route?.requestId) expect(body).toContain(turn.route.requestId)
  if (turn.route?.outcome) expect(body.toLowerCase()).toContain(String(turn.route.outcome).toLowerCase())
  if (turn.model?.nodeId) expect(body).toContain(turn.model.nodeId)
  expect(body).toMatch(/route:/i)
  expect(body).toMatch(/provenance:/i)

  await saveScreenshot(page, "nex")
})
