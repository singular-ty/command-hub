import { describe, expect, it } from "vitest"
import { pickNexRouteClass } from "@/lib/nex/route-class"

describe("pickNexRouteClass", () => {
  it("lets the operator override", () => {
    expect(pickNexRouteClass({ text: "hi", routeClass: "deep", images: ["x"] })).toBe("deep")
  })
  it("picks vision when images are present", () => {
    expect(pickNexRouteClass({ text: "what is this", images: ["base64"] })).toBe("vision")
  })
  it("picks private when context is tagged private", () => {
    expect(pickNexRouteClass({ text: "secret", contextTags: ["private"] })).toBe("private")
  })
  it("defaults local-only requests without images to private", () => {
    expect(pickNexRouteClass({ text: "hello" })).toBe("private")
  })
})
