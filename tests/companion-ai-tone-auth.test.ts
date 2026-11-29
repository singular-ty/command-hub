import { describe, expect, it } from "vitest"
import { estimateTone } from "@/lib/companion-ai/tone"
import { loopbackTrusted } from "@/lib/companion-ai/auth"

describe("companion tone estimate (lexical + voice signals)", () => {
  it("separates clearly positive and negative text", () => {
    expect(estimateTone("this is great, thank you, love it!").valence).toBeGreaterThan(0.2)
    expect(estimateTone("this is broken and I'm frustrated, it failed again").valence).toBeLessThan(-0.2)
  })
  it("handles negation", () => {
    expect(estimateTone("not good").valence).toBeLessThan(0)
  })
  it("caps and exclamation raise arousal", () => {
    expect(estimateTone("WHY IS THIS BROKEN!!!").arousal).toBeGreaterThan(estimateTone("why is this broken").arousal)
  })
})

const req = (h: Record<string, string>) => new Request("http://127.0.0.1:3100/api/companion/ai", { headers: h })
describe("companion loopback chat trust", () => {
  it("trusts same-origin loopback requests", () => {
    expect(loopbackTrusted(req({ host: "127.0.0.1:3100", "sec-fetch-site": "same-origin", origin: "http://127.0.0.1:3100" }), {})).toBe(true)
  })
  it("rejects cross-site origins, foreign hosts (DNS rebinding) and cross-site fetches", () => {
    expect(loopbackTrusted(req({ host: "127.0.0.1:3100", origin: "https://evil.example" }), {})).toBe(false)
    expect(loopbackTrusted(req({ host: "evil.example:3100" }), {})).toBe(false)
    expect(loopbackTrusted(req({ host: "127.0.0.1:3100", "sec-fetch-site": "cross-site" }), {})).toBe(false)
    expect(loopbackTrusted(req({ host: "hub:3000" }), {})).toBe(false)
  })
  it("can be disabled", () => {
    expect(loopbackTrusted(req({ host: "127.0.0.1:3100" }), { COMPANION_LOOPBACK_CHAT: "0" })).toBe(false)
  })
})
