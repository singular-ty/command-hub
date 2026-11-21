/**
 * Headless Chromium e2e against a locally running private hub.
 * Requires E2E_BASE_URL and HUB_API_TOKEN (set by `npm run test:e2e`).
 * These tests assert measured page data against live /api responses. They
 * do not start a mock server and they do not invent node or model values.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { defineConfig, devices } from "@playwright/test"

const baseURL = process.env.E2E_BASE_URL?.trim()
if (!baseURL) {
  throw new Error("E2E_BASE_URL is required. Use `npm run test:e2e`, which starts a local hub and sets it.")
}
if (!process.env.HUB_API_TOKEN?.trim()) {
  throw new Error("HUB_API_TOKEN is required for the e2e run.")
}

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 45_000 },
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: process.env.E2E_PLAYWRIGHT_REPORT || "playwright-report" }]],
  outputDir: process.env.E2E_PLAYWRIGHT_OUTPUT || "test-results/playwright-output",
  use: {
    baseURL,
    headless: true,
    browserName: "chromium",
    screenshot: "off",
    video: "off",
    trace: "off",
    actionTimeout: 30_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], channel: undefined } }],
})
