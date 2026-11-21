/**
 * /glyphsnap browser e2e against an isolated temp dataset — never the operator's captures.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { test, expect } from "@playwright/test"
import { api, fillHubToken, pageText, saveScreenshot } from "./helpers"

function dataDir(): string {
  const dir = process.env.GLYPHSNAP_DATA_DIR?.trim()
  if (!dir) throw new Error("GLYPHSNAP_DATA_DIR must be set to an isolated e2e temp dir")
  if (!dir.includes("e2e-data") && !dir.includes("tmp") && !dir.includes("test-results")) {
    throw new Error(`GLYPHSNAP_DATA_DIR looks like an operator dataset (${dir}); refusing to run`)
  }
  return dir
}

function sha256(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex")
}

async function drawStroke(page: import("@playwright/test").Page): Promise<void> {
  const canvas = page.locator("canvas")
  await expect(canvas).toBeVisible()
  const box = await canvas.boundingBox()
  if (!box || box.width < 100 || box.height < 100) throw new Error(`canvas box unusable: ${JSON.stringify(box)}`)
  const x0 = box.x + box.width * 0.22
  const y0 = box.y + box.height * 0.22
  const x1 = box.x + box.width * 0.78
  const y1 = box.y + box.height * 0.78
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  await page.mouse.move(x1, y0, { steps: 10 })
  await page.mouse.move(x1, y1, { steps: 10 })
  await page.mouse.move(x0, y1, { steps: 10 })
  await page.mouse.move(x0, y0, { steps: 10 })
  await page.mouse.up()
  await expect(page.getByText(/1 stroke/)).toBeVisible()
}

test("/glyphsnap empty start, save with SHA-256, fallback identify, train refuses below minimum", async ({ page }) => {
  const root = dataDir()
  const capturesRoot = path.join(root, "captures")
  // Isolated e2e dir only (dataDir() refuses operator paths). Start empty even if a prior run left files.
  if (fs.existsSync(capturesRoot)) fs.rmSync(capturesRoot, { recursive: true, force: true })
  fs.mkdirSync(capturesRoot, { recursive: true })
  expect(fs.readdirSync(capturesRoot)).toEqual([])

  await page.goto("/glyphsnap")
  await expect(page.getByPlaceholder("Hub token (session only)")).toBeVisible({ timeout: 45_000 })
  // First refresh may leave a "Status: unauthorized" banner; wait for empty state after the token is accepted.
  await fillHubToken(page, { placeholder: "Hub token (session only)", waitUntilAuthorized: false })
  await expect(page.getByText(/No captures yet/i)).toBeVisible({ timeout: 45_000 })

  const empty = await api("/api/glyphsnap?thumbs=0")
  expect(empty.status).toBe(200)
  expect(empty.json.ok).toBe(true)
  expect(empty.json.captures).toEqual([])
  const readiness = empty.json.readiness as { total?: number }
  expect(readiness.total ?? 0).toBe(0)
  const body0 = await pageText(page)
  expect(body0).toMatch(/nothing is pre-filled/i)
  expect(body0).not.toMatch(/gs_/)

  await page.getByRole("button", { name: /^Σ/ }).first().click()
  await drawStroke(page)
  await page.getByRole("button", { name: /Save as Σ/ }).click()
  await expect(page.getByText(/Saved Σ · png64 sha256 /i)).toBeVisible({ timeout: 45_000 })

  const listed = await api("/api/glyphsnap?thumbs=0")
  const captures = (listed.json.captures as Array<{ id: string; label: string; png64Sha256: string; verified: boolean }>) ?? []
  expect(captures).toHaveLength(1)
  expect(captures[0].label).toBe("Σ")
  expect(captures[0].verified).toBe(true)
  expect(captures[0].png64Sha256).toMatch(/^[0-9a-f]{64}$/)

  const capDir = path.join(root, "captures", captures[0].id)
  const meta = JSON.parse(fs.readFileSync(path.join(capDir, "meta.json"), "utf8")) as {
    files: Record<string, { sha256: string; bytes: number }>
  }
  for (const [name, file] of [
    ["strokes.json", "strokes"],
    ["glyph64.png", "png64"],
    ["glyph32.png", "png32"],
  ] as const) {
    const buf = fs.readFileSync(path.join(capDir, name))
    expect(meta.files[file], `meta.json missing ${file}`).toBeTruthy()
    expect(sha256(buf), `${name} must match meta.json SHA-256`).toBe(meta.files[file].sha256)
    expect(buf.length).toBe(meta.files[file].bytes)
  }
  expect(meta.files.png64.sha256).toBe(captures[0].png64Sha256)
  const msgSha = (await page.getByText(/Saved Σ · png64 sha256 /i).innerText()).match(/sha256\s+([0-9a-f]+)/i)?.[1]
  expect(msgSha).toBeTruthy()
  expect(captures[0].png64Sha256.startsWith(msgSha!)).toBe(true)

  // Save clears the canvas; identify on a fresh drawing with no captures pack (isolated dir).
  await page.getByRole("button", { name: "Identify" }).first().click()
  await drawStroke(page)
  await page.getByRole("button", { name: "Identify" }).nth(1).click()
  await expect(page.getByText(/printed procedural glyphs, not your drawings/i)).toBeVisible({ timeout: 120_000 })
  const identified = await pageText(page)
  expect(identified).toMatch(/printed procedural glyphs, not your drawings/i)
  expect(identified.toLowerCase()).not.toContain("glyphsnap_captures")
  // Fallback pack returns at least one label from the procedural model.
  expect(identified).toMatch(/[ΣΔΩΦΨλπ∞Θ∇⊕∴]/)

  await page.getByRole("button", { name: /Train on my captures/i }).click()
  await expect(page.getByText(/Not queued:/i)).toBeVisible({ timeout: 30_000 })
  const refused = await pageText(page)
  expect(refused).toMatch(/below \d+ captures/i)
  expect(refused).toMatch(/Σ\s+1\/\d+/)

  await saveScreenshot(page, "glyphsnap")
})
