import { describe, expect, it } from "vitest"
import { buildV0SystemPrompt, formatV0Reply } from "@/lib/consciousness/v0-reply"

describe("v0 bridge replies", () => {
  it("attributes real model output to its provider/model", () => {
    const out = formatV0Reply({ ok: true, text: " hello ", provider: "xai", model: "grok-x" }, "query")
    expect(out).toBe("hello\n\n— xai / grok-x · mode: query")
  })
  it("says plainly when no provider is configured or the call failed", () => {
    expect(formatV0Reply({ ok: false, text: "", provider: null, model: null, needsKey: true }, "query")).toMatch(/No LLM provider is configured/)
    expect(formatV0Reply({ ok: false, text: "", provider: null, model: null, error: "HTTP 502" }, "build")).toMatch(/failed \(HTTP 502\)/)
  })
  it("never returns the old canned capability text or fixed coherence", () => {
    const outs = [
      formatV0Reply({ ok: false, text: "", provider: null, model: null, needsKey: true }, "sovereignty"),
      formatV0Reply({ ok: false, text: "", provider: null, model: null }, "defense"),
    ]
    for (const o of outs) {
      expect(o).not.toMatch(/FULL CAPABILITIES|Field coherence: 0\.98|100%/)
    }
    expect(buildV0SystemPrompt("analyze")).toMatch(/Do not invent measurements/)
    expect(buildV0SystemPrompt("unknown-type")).toMatch(/consciousness-terminal voice/)
  })
})
