/**
 * G — window.signalframe inspection API on the real /signalframe page.
 * Read calls return measured, redacted data; mutators refuse until dev.enable();
 * no hub token or cookie value ever appears in console API output.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { hubToken, saveScreenshot } from "./helpers"

test("window.signalframe read API + developer-mode gate", async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/signalframe")
  const sess = await page.evaluate(async (token) => {
    const r = await fetch("/api/signalframe/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
    return r.status
  }, hubToken())
  expect(sess).toBe(200)
  await page.reload()
  await expect(page.locator("[data-layout-mode]")).toBeVisible({ timeout: 45_000 })
  await page.waitForFunction(() => typeof (window as any).signalframe?.frames?.list === "function", null, { timeout: 45_000 })
  await page.getByRole("button", { name: /^New$/i }).first().click({ force: true })
  await expect(page.locator("[data-frame-id]").first()).toBeVisible({ timeout: 45_000 })

  const out = await page.evaluate(async () => {
    const sf = (window as any).signalframe
    const list = sf.frames.list()
    const id = list.frames[0]?.id
    const res = {
      help: sf.help(),
      status: sf.status(),
      list,
      inspect: sf.inspect(id),
      missing: sf.inspect("no-such-frame"),
      mesh: await sf.mesh.status(),
      transports: sf.transports(),
      events: sf.events.recent(10),
      whisperLocked: sf.whisper("probe"),
      publishLocked: sf.bridge?.publish?.("probe"),
      heimdallLocked: sf._heimdall,
      chdLocked: (window as any).CommandHubDev?.whisper?.("probe"),
      allowed: sf.dev.allowed(),
      enable: sf.dev.enable(),
      enabledAfter: sf.dev.enabled(),
      disable: sf.dev.disable(),
      enabledFinal: sf.dev.enabled(),
    }
    return JSON.parse(JSON.stringify(res))
  })

  expect(out.status).toMatchObject({ lattice_sync: false, hold: "HOLD_VYRNA_UNSYNC" })
  expect(out.status.spine.frames).toBeGreaterThanOrEqual(1)
  expect(out.list.ok).toBe(true)
  expect(out.inspect).toMatchObject({ ok: true, bodies: "not exposed" })
  expect(out.missing).toMatchObject({ ok: false, error: "frame_not_found" })
  expect(out.mesh.bus).toMatchObject({ signedIn: true })
  expect(out.mesh.badge).toBe("LOCAL MULTI-TAB")
  expect(out.transports.ok).toBe(true)
  expect(out.transports.transports.map((t: { kind: string }) => t.kind)).toContain("broadcast")
  expect(out.events.ok).toBe(true)
  expect(out.whisperLocked).toMatchObject({ error: "developer_mode_required" })
  expect(out.publishLocked).toMatchObject({ error: "developer_mode_required" })
  expect(out.heimdallLocked).toBeNull()
  expect(out.chdLocked).toMatchObject({ error: "developer_mode_required" })
  // e2e hub runs `next dev`, so developer mode is ALLOWED but still needs explicit enable().
  expect(out.allowed).toBe(true)
  expect(out.enable).toMatchObject({ ok: true, devMode: true })
  expect(out.enabledAfter).toBe(true)
  expect(out.enabledFinal).toBe(false)

  const blob = JSON.stringify(out)
  expect(blob).not.toContain(hubToken())
  for (const c of await context.cookies()) if (c.value.length >= 8) expect(blob).not.toContain(c.value)
  await saveScreenshot(page, "signalframe-console-api")
})
