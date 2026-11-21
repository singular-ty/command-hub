import { describe, it, expect } from "vitest"
import { listAutonomySuites, parseVitestJson, runAutonomySuites, AUTONOMY_SUITE_RE } from "@/lib/testing/autonomy-runs"

describe("ai-autonomy-tests real runner", () => {
  it("lists only autonomy suites that exist in tests/", () => {
    const s = listAutonomySuites()
    expect(s.length).toBeGreaterThan(0)
    for (const f of s) expect(f).toMatch(/^tests\/.+\.test\.ts$/)
    for (const f of s) expect(AUTONOMY_SUITE_RE.test(f)).toBe(true)
  })

  it("parser rejects non-JSON", () => {
    expect(parseVitestJson("not json")).toBeNull()
  })

  it("parser computes rates from runner output", () => {
    const p = parseVitestJson(
      JSON.stringify({
        success: false,
        testResults: [
          {
            name: `${process.cwd()}/tests/x.test.ts`,
            status: "failed",
            startTime: 1,
            endTime: 11,
            assertionResults: [
              { title: "a", status: "passed" },
              { title: "b", status: "failed", failureMessages: ["boom"] },
              { title: "c", status: "skipped" },
            ],
          },
        ],
      }),
    )!
    expect(p.suites[0]).toMatchObject({ file: "tests/x.test.ts", passed: 1, failed: 1, skipped: 1, passRatePct: 50, status: "fail", durationMs: 10 })
    expect(p.suites[0].failures[0].message).toBe("boom")
  })

  it.skipIf(process.env.HUB_AUTONOMY_RUN === "1")(
    "runs a real vitest subprocess and parses its JSON",
    async () => {
      const suite = listAutonomySuites().find((f) => f.includes("scope-ladder")) || listAutonomySuites()[0]
      const run = await runAutonomySuites([suite])
      expect(run.error).toBeNull()
      expect(run.suites.length).toBe(1)
      expect(run.suites[0].file).toBe(suite)
      expect(run.totals.total).toBeGreaterThan(0)
      expect(run.totals.passed + run.totals.failed + run.totals.skipped).toBe(run.totals.total)
    },
    120_000,
  )

  it("refuses files that are not autonomy suites", async () => {
    const run = await runAutonomySuites(["tests/../package.json"])
    expect(run.error).toMatch(/no matching/)
  })
})
