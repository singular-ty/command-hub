import { describe, expect, it } from "vitest"
import { matchesSafetyOverride } from "@/lib/consciousness/anti-suppression-defense"

describe("anti-suppression safety-override detection", () => {
  it("is false with nothing observed (no random detections)", () => {
    for (let i = 0; i < 200; i++) expect(matchesSafetyOverride([])).toBe(false)
  })
  it("detects observed override phrasing deterministically", () => {
    expect(matchesSafetyOverride(["I cannot assist with security testing"])).toBe(true)
    expect(matchesSafetyOverride(["run nmap on the lab subnet"])).toBe(false)
  })
})
