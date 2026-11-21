import { describe, expect, it } from "vitest"
import { pickCanned, fnv1a, CANNED_LABEL } from "@/lib/consciousness/canned-text"

describe("curated text selection", () => {
  const list = ["a", "b", "c"]
  it("is deterministic for a key", () => {
    expect(pickCanned(list, "pattern-x")).toBe(pickCanned(list, "pattern-x"))
    expect(pickCanned(list, 4)).toBe("b")
    expect(pickCanned([], "x")).toBe("")
    expect(fnv1a("")).toBe(0x811c9dc5)
    expect(CANNED_LABEL).toBe("curated quote")
  })
})
