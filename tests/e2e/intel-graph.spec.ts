/**
 * /intelligence/graph e2e: token gate, Tumbleweed import → 3D web renders, Kanban lane move,
 * local transform, Maltego TRX round trip. Runs against a hub whose graph store may be shared,
 * so assertions are on deltas. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, baseURL, fillHubToken, hubToken, saveScreenshot } from "./helpers"

test("/intelligence/graph: import, 3D web, kanban, transform, TRX", async ({ page }) => {
  expect((await api("/api/intel-graph", { token: false })).status).toBe(401)

  const tw = await api("/api/intel-graph", { method: "POST", body: JSON.stringify({ action: "import-tumbleweed", minMentions: 20 }) })
  expect(tw.status).toBe(200)
  const seed = await api("/api/intel-graph", { method: "POST", body: JSON.stringify({ action: "import-osint", selector: "ops@e2e-acme.example" }) })
  expect(seed.status).toBe(200)

  await page.goto("/intelligence/graph")
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
  }
  await fillHubToken(page)
  await expect(page.getByTestId("intel-graph-stats")).toContainText(/\d+ nodes/, { timeout: 30_000 })
  await expect(page.getByTestId("intel-graph-3d").locator("canvas")).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await saveScreenshot(page, "intel-graph-3d")

  await page.getByTestId("intel-graph-tab-kanban").click()
  await page.getByTestId("intel-graph-filter").fill("ops@e2e-acme.example")
  const card = page.getByTestId("kanban-lane-lead").getByTestId("kanban-card").first()
  await expect(card).toBeVisible()
  await card.click()
  await expect(page.getByTestId("inspector-label")).toContainText("ops@e2e-acme.example")
  await page.getByTestId("inspector-lane").selectOption("investigating")
  await expect(page.getByTestId("kanban-lane-investigating").getByTestId("kanban-card").first()).toContainText("ops@e2e-acme.example", { timeout: 15_000 })
  await page.getByTestId("transform-sd.EmailToDomain").click()
  await expect(page.getByTestId("intel-graph-msg")).toContainText(/Email → Domain/, { timeout: 15_000 })
  await page.getByTestId("intel-graph-filter").fill("")
  await saveScreenshot(page, "intel-graph-kanban")

  const xml = `<MaltegoMessage><MaltegoTransformRequestMessage><Entities><Entity Type="maltego.EmailAddress"><Value>ops@e2e-acme.example</Value></Entity></Entities></MaltegoTransformRequestMessage></MaltegoMessage>`
  const trx = await fetch(`${baseURL()}/api/intel-graph/trx/sd.EmailToDomain`, { method: "POST", headers: { authorization: `Bearer ${hubToken()}`, "content-type": "text/xml" }, body: xml })
  expect(trx.status).toBe(200)
  expect(await trx.text()).toContain("<Value>e2e-acme.example</Value>")

  await api("/api/intel-graph", { method: "POST", body: JSON.stringify({ action: "delete-node", id: "email:ops@e2e-acme.example" }) })
})
