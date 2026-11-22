/**
 * SignalFrame glyph frame — a real mouse-drawn stroke goes through the guarded route into the
 * GlyphSnap identify engine (SIGIL2VEC image) and the result renders in the Frame.
 * Needs SYMTRAIN_ENGINES_DIR + SYMTRAIN_PYTHON (set by scripts/test-e2e.sh); if engines are absent
 * the Frame must say "not identified" — never a made-up label.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, hubToken, saveScreenshot } from "./helpers"

const sigma = {
  canvas: { w: 160, h: 160 },
  strokes: [{ pointerType: "mouse", points: [[20, 20, 0, 0.5], [140, 20, 10, 0.5], [80, 80, 20, 0.5], [140, 140, 30, 0.5], [20, 140, 40, 0.5]] }],
}

test("glyph API is guarded and returns sanitized identify (not stored)", async () => {
  const anon = await api("/api/signalframe/glyph", { method: "POST", token: false, headers: { "content-type": "application/json" }, body: JSON.stringify(sigma) })
  expect([401, 403]).toContain(anon.status)
  const r = await api("/api/signalframe/glyph", { method: "POST", body: JSON.stringify(sigma) })
  expect(r.status).toBe(200)
  expect(r.json.query).toMatchObject({ strokes: 1, stored: false })
  const s = JSON.stringify(r.json)
  expect(s).not.toContain(hubToken())
  expect(s).not.toMatch(/"\/(?:workspace|home|srv|tmp)\//)
})

test("draw Σ in a Frame's glyph pad → SIGIL2VEC-IMAGE result in the Frame", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/signalframe")
  // Real same-origin browser exchange: one-shot run token → HttpOnly session cookie.
  const sess = await page.evaluate(async (token) => {
    const r = await fetch("/api/signalframe/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
    return r.status
  }, hubToken())
  expect(sess).toBe(200)
  await page.reload()
  await expect(page.locator("[data-layout-mode]")).toBeVisible({ timeout: 45_000 })
  const neu = page.getByRole("button", { name: /^New$/i }).first()
  await neu.click({ force: true })
  const frame = page.locator("[data-frame-id]").last()
  await expect(frame).toBeVisible({ timeout: 45_000 })
  await frame.getByRole("button", { name: "Glyph pad" }).click()
  const pad = frame.locator("[data-glyph-pad] canvas")
  await expect(pad).toBeVisible()
  const b = (await pad.boundingBox())!
  const pts: Array<[number, number]> = [[20, 20], [140, 20], [80, 80], [140, 140], [20, 140]]
  await page.mouse.move(b.x + pts[0][0] * (b.width / 160), b.y + pts[0][1] * (b.height / 160))
  await page.mouse.down()
  for (const [x, y] of pts.slice(1)) await page.mouse.move(b.x + x * (b.width / 160), b.y + y * (b.height / 160), { steps: 8 })
  await page.mouse.up()
  const resp = page.waitForResponse((r) => r.url().includes("/api/signalframe/glyph") && r.request().method() === "POST", { timeout: 90_000 })
  await frame.getByRole("button", { name: /identify/i }).click()
  const res = await resp
  expect(res.status()).toBe(200)
  const j = await res.json()
  if (j.identify?.ok) {
    await expect(frame).toContainText(/SIGIL2VEC-IMAGE/i, { timeout: 30_000 })
    await expect(frame).toContainText(j.identify.top[0].label)
  } else {
    await expect(frame).toContainText(/not identified/i, { timeout: 30_000 })
  }
  await saveScreenshot(page, "signalframe-glyph")
})
