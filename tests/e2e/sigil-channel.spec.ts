/**
 * /sigil-channel browser e2e: real identities, real seal/open through /api/sigil-channel,
 * computed cymatic pattern, honest music21 status, tamper rejection.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import { api, fillReactInput, hubToken } from "./helpers"

async function shot(page: import("@playwright/test").Page, testId: string, name: string) {
  const dir = process.env.E2E_SCREENSHOT_DIR?.trim() || path.join(process.cwd(), "test-results", "screenshots")
  fs.mkdirSync(dir, { recursive: true })
  const el = page.getByTestId(testId).first()
  await el.scrollIntoViewIfNeeded()
  await el.screenshot({ path: path.join(dir, `${name}.png`) })
}

test("/sigil-channel: identities → encrypt+sign glyph/tone/cymatic → decrypt+verify → tamper rejected", async ({ page }) => {
  expect((await api("/api/sigil-channel", { token: false })).status).toBe(401)
  const st = await api("/api/sigil-channel")
  expect(st.status).toBe(200)
  const music21 = st.json.music21 as { available: boolean }

  const suffix = Date.now().toString(36)
  const alice = `e2e-alice-${suffix}`
  const bob = `e2e-bob-${suffix}`

  await page.goto("/sigil-channel")
  await fillReactInput(page.getByTestId("hub-token"), hubToken())
  await expect(page.getByTestId("music21-status")).toContainText(music21.available ? /music21: \d/ : /unavailable/)

  for (const id of [alice, bob]) {
    await fillReactInput(page.getByTestId("new-id"), id)
    await page.getByTestId("create-id").click()
    await expect(page.getByTestId("identity-list")).toContainText(id)
  }

  await page.getByTestId("from").selectOption(alice)
  await page.getByTestId("to").selectOption(bob)
  await fillReactInput(page.getByTestId("glyph-text"), "ward of returning")
  await fillReactInput(page.getByTestId("message"), "glyph attached for bob")
  await page.getByTestId("seal").click()

  await expect(page.getByTestId("sealed-raw")).not.toHaveValue("")
  await expect(page.getByTestId("affect").first()).toContainText("SIMULATED FEELING")
  await expect(page.getByTestId("tone-notes").first()).toContainText(/[A-G]#?4/)
  const lines = await page.getByTestId("cymatic-pattern").first().locator("line").count()
  expect(lines).toBeGreaterThan(50)
  await expect(page.getByTestId("music21").first()).toContainText(music21.available ? /music21 \d/ : /music21 unavailable/)
  await shot(page, "cymatic-pattern", "sigil-channel-sealed-pattern")

  await expect(page.getByTestId("open-as")).toHaveValue(bob)
  await page.getByTestId("open").click()
  const opened = page.getByTestId("opened")
  await expect(opened).toContainText("signature verified")
  await expect(opened).toContainText(alice)
  await expect(opened).toContainText("glyph attached for bob")
  await expect(opened.getByTestId("consistency")).toContainText("layers consistent")
  await shot(page, "opened", "sigil-channel-opened")

  // Replaying the same sealed bytes is rejected by the replay window.
  await page.getByTestId("open").click()
  await expect(opened).toContainText("rejected: replay rejected")

  // Tamper with the ciphertext region: signature/decryption must fail.
  const raw = await page.getByTestId("sealed-raw").inputValue()
  const i = Math.floor(raw.length / 2)
  const flipped = raw.slice(0, i) + (raw[i] === "A" ? "B" : "A") + raw.slice(i + 1)
  await fillReactInput(page.locator('textarea[placeholder="sealed message (base64)"]'), flipped)
  await page.getByTestId("open").click()
  await expect(opened).toContainText(/rejected: (signature rejected|decryption failed|bad|truncated|nonce mismatch|recipient mismatch)/)
})
