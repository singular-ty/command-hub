/**
 * Connector mesh e2e against a live hub: connector status cards (honest needs-key / ready), one-query
 * fan-out for a CVE (Exploit-DB offline or web) and for a public IP (Shodan InternetDB, free), results
 * merged into the graph. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"

test("connector mesh: status, CVE + IP fan-out into the graph", async ({ page }) => {
  test.setTimeout(180_000)
  expect((await api("/api/intel-graph/connectors", { token: false })).status).toBe(401)
  const status = await api("/api/intel-graph/connectors")
  expect(status.status).toBe(200)
  const conns = status.json.connectors as Array<{ id: string; state: string; envKeys: string[] }>
  for (const c of conns) expect(["ready", "needs-key", "not-installed", "web-fallback"]).toContain(c.state)

  await page.goto("/intelligence/graph?view=connectors")
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
  }
  await fillHubToken(page)
  await expect(page.getByTestId("intel-graph-connectors")).toBeVisible({ timeout: 30_000 })
  for (const c of conns) await expect(page.getByTestId(`connector-state-${c.id}`)).toContainText(c.state)
  await saveScreenshot(page, "connector-mesh-status")

  // CVE fan-out: Exploit-DB (free) — offline archive or exploit-db.com fallback.
  await page.getByTestId("fanout-selector").fill("CVE-2017-5638")
  await page.getByTestId("fanout-keyed").uncheck()
  await page.getByTestId("fanout-run").click()
  const cveRow = page.getByTestId("fanout-row-sd.CVEToExploits").first()
  await expect(cveRow).toHaveAttribute("data-status", "ok", { timeout: 60_000 })
  await expect(page.getByTestId("inspector-label")).toContainText(/CVE-2017-5638/i)

  // IP fan-out: Shodan InternetDB (free) + keyed rows honestly skipped/needs-key.
  await page.getByTestId("fanout-selector").fill("8.8.8.8")
  await page.getByTestId("fanout-keyed").check()
  await page.getByTestId("fanout-run").click()
  await expect(page.getByTestId("fanout-row-sd.IPToShodanInternetDB").first()).toHaveAttribute("data-status", "ok", { timeout: 60_000 })
  const shodanHost = page.getByTestId("fanout-row-sd.IPToShodanHost").first()
  const shodanState = conns.find((c) => c.id === "shodan")!.state
  if (shodanState === "needs-key") await expect(shodanHost).toHaveAttribute("data-status", "needs_key")
  await saveScreenshot(page, "connector-mesh-fanout")

  const g = await api("/api/intel-graph")
  const nodes = (g.json.graph as { nodes: Array<{ id: string }> }).nodes
  expect(nodes.some((n) => n.id.startsWith("exploit:EDB-"))).toBe(true)
  expect(nodes.some((n) => n.id === "domain:dns.google")).toBe(true)
  for (const id of ["vulnerability:CVE-2017-5638", "ip:8.8.8.8"]) await api("/api/intel-graph", { method: "POST", body: JSON.stringify({ action: "delete-node", id }) })
})
