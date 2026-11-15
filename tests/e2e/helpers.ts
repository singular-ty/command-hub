/**
 * Shared helpers for private-hub browser e2e tests.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { expect, type Page, type APIResponse } from "@playwright/test"

export const baseURL = (): string => {
  const u = process.env.E2E_BASE_URL?.trim()
  if (!u) throw new Error("E2E_BASE_URL is not set")
  return u.replace(/\/$/, "")
}

export const hubToken = (): string => {
  const t = process.env.HUB_API_TOKEN?.trim()
  if (!t) throw new Error("HUB_API_TOKEN is not set")
  return t
}

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${hubToken()}`, "content-type": "application/json", ...extra }
}

export async function api(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; token?: boolean } = {},
): Promise<{ res: Response; status: number; json: Record<string, unknown> }> {
  const headers = init.token === false ? { ...(init.headers ?? {}) } : { ...authHeaders(), ...(init.headers ?? {}) }
  const res = await fetch(`${baseURL()}${path}`, { method: init.method ?? "GET", headers, body: init.body })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    json = { raw: text }
  }
  return { res, status: res.status, json }
}


/** Set a React controlled input/textarea so onChange fires (Playwright fill() often only sets the DOM value). */
export async function fillReactInput(locator: import("@playwright/test").Locator, value: string): Promise<void> {
  await locator.evaluate((el, v) => {
    const node = el as HTMLInputElement | HTMLTextAreaElement
    const proto = node instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
    const last = node.value
    setter?.call(node, v)
    const tracker = (node as unknown as { _valueTracker?: { setValue: (s: string) => void } })._valueTracker
    tracker?.setValue(last)
    node.dispatchEvent(new InputEvent("input", { bubbles: true, cancelable: true, inputType: "insertFromPaste", data: v }))
    node.dispatchEvent(new Event("change", { bubbles: true }))
  }, value)
  await expect(locator).toHaveValue(value)
}

/** Type the Hub API token field, then refresh. /brain and /shdl use "Hub API token"; /glyphsnap uses a different placeholder. */
export async function fillHubToken(page: Page, opts: { placeholder?: string; waitUntilAuthorized?: boolean } = {}): Promise<void> {
  const placeholder = opts.placeholder ?? "Hub API token"
  const input = page.locator(`input[placeholder="${placeholder}"]`)
  await expect(input).toBeVisible({ timeout: 45_000 })
  await input.click()
  await fillReactInput(input, hubToken())
  const refresh = page.getByRole("button", { name: /refresh/i }).first()
  if (await refresh.count()) {
    const pending = page.waitForResponse((r) => r.url().includes("/api/") && r.request().method() === "GET", { timeout: 45_000 }).catch(() => null)
    await refresh.click()
    await pending
  }
  if (opts.waitUntilAuthorized !== false) {
    await expect(page.locator("main")).not.toContainText(/unauthorized/i, { timeout: 45_000 })
  }
}

export async function saveScreenshot(page: Page, name: string): Promise<string> {
  const dir = process.env.E2E_SCREENSHOT_DIR?.trim() || path.join(process.cwd(), "test-results", "screenshots")
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, `${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

export async function expectUnauthorized(res: APIResponse | { status: number; json: Record<string, unknown> }): Promise<void> {
  const status = "status" in res && typeof res.status === "function" ? res.status() : (res as { status: number }).status
  expect(status, "unauthenticated privileged call must be 401 when HUB_API_TOKEN is configured").toBe(401)
  const json = "json" in res && typeof (res as APIResponse).json === "function" ? await (res as APIResponse).json() : (res as { json: Record<string, unknown> }).json
  expect(String(json.error ?? "")).toMatch(/unauthorized/i)
}

/** Visible body text of the page (not a stub label). */
export async function pageText(page: Page): Promise<string> {
  return page.locator("main").innerText()
}
