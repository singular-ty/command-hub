/**
 * Person & Place Recon e2e against a live hub started with PERSON_RECON_ENABLED=1: lawful gate in the UI,
 * an audited out-of-scope denial, real public-API username correlation, EXIF from an operator-provided file,
 * and geofenced place recon (OSM + Wikimedia Commons; Flickr/WiGLE honest needs-key).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { api, fillHubToken, saveScreenshot } from "./helpers"
import { jpegWithExif, sampleTiff } from "../fixtures/person-recon-exif"

test("person & place recon: gate, denial, username, EXIF, place", async ({ page }) => {
  test.setTimeout(180_000)
  expect((await api("/api/recon/person", { token: false })).status).toBe(401)
  const st = await api("/api/recon/person")
  expect(st.status).toBe(200)
  test.skip(st.json.enabled !== true, "hub not started with PERSON_RECON_ENABLED=1")

  const created = await api("/api/offsec/scope", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "e2e person recon",
      authorizationRef: "E2E self-audit",
      authorizedTargets: ["username:octocat", "geo:51.5007/-0.1246/400", "media:*"],
      operatorIdentity: "e2e",
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
    }),
  })
  const scopeId = (created.json.scope as { id: string }).id
  await api("/api/offsec/scope", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "activate", id: scopeId }) })
  try {
    await page.goto("/offsec/person-recon")
    const modal = page.getByRole("dialog")
    if (await modal.waitFor({ state: "visible", timeout: 8_000 }).then(() => true, () => false)) {
      await modal.getByRole("checkbox").check()
      await modal.getByRole("button", { name: /acknowledge/i }).click()
    }
    await fillHubToken(page)
    await page.getByRole("button", { name: /refresh/i }).click()
    await expect(page.getByTestId("person-recon-enabled")).toContainText("stage 1 unlocked", { timeout: 30_000 })
    await expect(page.getByTestId("recon-username-run")).toBeDisabled()

    await page.getByTestId("gate-scope").selectOption(scopeId)
    await expect(page.getByTestId("gate-scope-targets")).toContainText("username:octocat")
    await page.getByTestId("gate-basis").selectOption("self-audit")
    await page.getByTestId("gate-ack").check()
    await expect(page.getByTestId("gate-attest")).toHaveValue(`authorized under scope ${scopeId}`)

    // Out-of-scope subject: denied before any lookup, audited.
    await page.getByTestId("recon-username").fill("torvalds")
    await page.getByTestId("recon-username-run").click()
    await expect(page.getByTestId("recon-error")).toContainText("stage2_subject_not_in_scope", { timeout: 15_000 })

    // In-scope subject: real public profile APIs.
    await page.getByTestId("recon-username").fill("octocat")
    await page.getByTestId("recon-username-run").click()
    await expect(page.getByTestId("recon-hit-github")).toHaveAttribute("data-exists", "true", { timeout: 60_000 })
    await expect(page.getByTestId("recon-correlations")).toBeVisible()
    await saveScreenshot(page, "person-recon-username")

    // EXIF from a file the operator provides.
    await page.getByTestId("recon-tab-media").click()
    await page.getByTestId("recon-media-file").setInputFiles({ name: "evidence.jpg", mimeType: "image/jpeg", buffer: jpegWithExif(sampleTiff()) })
    await page.getByTestId("recon-media-run").click()
    await expect(page.getByTestId("recon-exif")).toContainText("51.5007", { timeout: 30_000 })
    await expect(page.getByTestId("recon-exif")).toContainText("TestCam Model X1")
    await saveScreenshot(page, "person-recon-exif")

    // Place recon inside the geofence: OSM + Commons real, Flickr/WiGLE needs_key unless configured.
    await page.getByTestId("recon-tab-place").click()
    await page.getByTestId("recon-lat").fill("51.5007")
    await page.getByTestId("recon-lon").fill("-0.1246")
    await page.getByTestId("recon-place-run").click()
    const place = page.getByTestId("recon-place")
    await expect(place).toContainText("Wikimedia Commons:", { timeout: 60_000 })
    const geo = st.json.geoSources as Record<string, string>
    if (geo.flickr === "needs-key") await expect(place).toContainText("Flickr: needs_key")
    if (geo.wigle === "needs-key") await expect(place).toContainText("WiGLE: needs_key")
    await saveScreenshot(page, "person-recon-place")

    await page.getByTestId("recon-tab-history").click()
    await expect(page.getByTestId("recon-history")).toContainText("Graph Search")
  } finally {
    await api("/api/offsec/scope", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "delete", id: scopeId }) })
  }
})
