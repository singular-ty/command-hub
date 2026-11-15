/**
 * /glyphsnap e2e is reserved until that page lands on private main.
 * This file does not import or modify any glyphsnap sources (in-flight branch).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { test, expect } from "@playwright/test"
import { baseURL } from "./helpers"

test("/glyphsnap is skipped until the page exists on main", async ({ request }) => {
  const res = await request.get(`${baseURL()}/glyphsnap`, { maxRedirects: 0 })
  if (res.status() === 404) {
    test.skip(true, "/glyphsnap has not landed on private main yet; add a real-data assertion when it does.")
  }
  // If it did land between branch creation and this run, fail closed: do not invent assertions.
  expect(res.status(), "glyphsnap appeared on main without a dedicated real-data e2e assertion — extend this spec before merging a green run that hits the page").toBe(404)
})
