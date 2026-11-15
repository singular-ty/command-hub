import { describe, it, expect } from "vitest"
import { byteEntropy, entropyProfile, escapeHtml } from "@/lib/live/message-metrics"

describe("message metrics", () => {
  it("entropy is measured from content", () => {
    expect(byteEntropy("")).toBe(0)
    expect(byteEntropy("aaaa")).toBe(0)
    expect(byteEntropy("ab")).toBeCloseTo(1 / 8, 4)
    expect(byteEntropy("The quick brown fox")).toBeGreaterThan(byteEntropy("aaaaaaaaaaaaaaaaaaa"))
  })
  it("profile is deterministic (no noise)", () => {
    expect(entropyProfile("hello world, hello hub", 5)).toEqual(entropyProfile("hello world, hello hub", 5))
    expect(entropyProfile("", 3)).toEqual([0, 0, 0])
  })
  it("escapes HTML in message bodies", () => {
    expect(escapeHtml('<img src=x onerror="a">')).toBe("&lt;img src=x onerror=&quot;a&quot;&gt;")
  })
})
