import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { RULE_PRIOR_BASIS } from "@/lib/consciousness/symbolic-forecast"

describe("symbolic forecast confidence basis", () => {
  it("labels every fallback rule's fixed confidence as an uncalibrated prior", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../lib/consciousness/symbolic-forecast.ts"), "utf8")
    const a = src.indexOf("private generateFallbackForecast")
    const b = src.indexOf("private calculateCoherenceTrend")
    const body = src.slice(a, b)
    const confidences = body.match(/confidence:\s*0\.\d+/g) || []
    expect(confidences.length).toBeGreaterThan(0)
    expect((body.match(/confidence_basis:\s*RULE_PRIOR_BASIS/g) || []).length).toBe(confidences.length)
    expect(RULE_PRIOR_BASIS).toMatch(/not calibrated/)
  })
})
