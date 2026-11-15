/**
 * /sigpod must render the live fabric snapshot, matching GET /api/sigpod.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, pageText, saveScreenshot } from "./helpers"

test("/sigpod shows probed node values that match /api/sigpod", async ({ page }) => {
  const { status, json } = await api("/api/sigpod")
  expect(status).toBe(200)
  const nodes = (json.nodes as Array<Record<string, unknown>>) ?? []
  const models = (json.models as Array<Record<string, unknown>>) ?? []
  expect(nodes.length, "fabric must report at least the local host").toBeGreaterThan(0)
  const local = nodes.find((n) => n.id === "hub-local") ?? nodes[0]
  expect(local).toBeTruthy()
  const present = models.filter((m) => m.presence === "present" && m.available === true)
  const runpod = json.runpod as { status?: string } | undefined

  await page.goto("/sigpod")
  await expect(page.getByRole("heading", { name: /compute fabric console/i })).toBeVisible()
  await expect(page.getByText(String(local.id), { exact: true }).first()).toBeVisible({ timeout: 45_000 })

  const body = await pageText(page)
  expect(body).toContain(String(local.id))
  if (local.label) expect(body).toContain(String(local.label))
  if (local.reachability) expect(body.toLowerCase()).toContain(String(local.reachability).replace(/_/g, " "))
  const cap = local.capability as { cpu?: { modelName?: string; logicalCpus?: number }; ram?: { memTotalBytes?: number } } | null
  if (cap?.cpu?.modelName) expect(body).toContain(cap.cpu.modelName)
  if (cap?.cpu?.logicalCpus != null) expect(body).toContain(String(cap.cpu.logicalCpus))
  for (const m of present.slice(0, 6)) {
    expect(body, `present model ${m.name} must be listed`).toContain(String(m.name))
  }
  if (runpod?.status) expect(body).toContain(runpod.status)

  await saveScreenshot(page, "sigpod")
})
