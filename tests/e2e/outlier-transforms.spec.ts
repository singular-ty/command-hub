/**
 * AXIOS outlier transforms e2e against a live hub: connector cards (free ready / keyed needs-key), live RDAP +
 * passive DNS + favicon hash into the graph, Timeline view built from those dates, Identities view.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"

const post = (body: unknown) => api("/api/intel-graph", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

test("outlier transforms: RDAP + pDNS + favicon → timeline, identities, needs-key", async ({ page }) => {
  test.setTimeout(240_000)
  const conns = (await api("/api/intel-graph/connectors")).json.connectors as Array<{ id: string; state: string }>
  const st = Object.fromEntries(conns.map((c) => [c.id, c.state]))
  expect(st).toMatchObject({ "ct-certs": "ready", "mnemonic-pdns": "ready", favicon: "ready", rdap: "ready" })
  for (const id of ["securitytrails", "virustotal", "circl-pdns", "fofa"]) expect(["ready", "needs-key"]).toContain(st[id])

  await post({ action: "add-node", type: "domain", value: "example.org" })
  const rdap = await post({ action: "transform", type: "domain", value: "example.org", transform: "sd.ToRDAP" })
  expect(rdap.json.ok).toBe(true)
  const pdns = await post({ action: "transform", type: "domain", value: "example.org", transform: "sd.PassiveDNSMnemonic" })
  expect([true, false]).toContain(pdns.json.ok) // free tier may rate-limit; an honest error is acceptable
  if (!pdns.json.ok) expect(["rate_limited", "upstream_error", "upstream_unreachable"]).toContain(pdns.json.error)
  if (st["circl-pdns"] === "needs-key") {
    const nk = await post({ action: "transform", type: "domain", value: "example.org", transform: "sd.PassiveDNSCIRCL" })
    expect(nk.json.error).toBe("needs_key")
  }

  await page.goto("/intelligence/graph?view=timeline")
  const modal = page.getByRole("dialog")
  if (await modal.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false)) {
    await modal.getByRole("checkbox").check()
    await modal.getByRole("button", { name: /acknowledge/i }).click()
  }
  await fillHubToken(page)
  await page.getByTestId("intel-graph-tab-timeline").click()
  await page.getByTestId("timeline-run").click()
  await expect(page.locator('[data-testid="timeline-event"][data-kind="registration"]').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId("timeline-total")).toContainText("dated event")
  await saveScreenshot(page, "outlier-timeline")

  await page.getByTestId("intel-graph-tab-identities").click()
  await page.getByTestId("identities-run").click()
  await expect(page.getByTestId("identities-stats")).toContainText("candidate(s)", { timeout: 15_000 })
  await saveScreenshot(page, "outlier-identities")

  await page.getByTestId("intel-graph-tab-connectors").click()
  await expect(page.getByTestId("connector-rdap")).toHaveAttribute("data-state", "ready")
  await expect(page.getByTestId("connector-securitytrails")).toHaveAttribute("data-state", st.securitytrails)
  await post({ action: "delete-node", id: "domain:example.org" })
})
