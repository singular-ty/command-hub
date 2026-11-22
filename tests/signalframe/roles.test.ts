import { describe, it, expect } from "vitest"
import { normalizeRole, normalizeLoadedState } from "@/lib/signalframe/normalize"
import { MESSAGE_ROLES } from "@/types/signalframe"
import { frameTemplates, createFrameFromTemplate } from "@/lib/frame-templates"

describe("signalframe message roles", () => {
  it("has exactly one role dialect", () => {
    expect([...MESSAGE_ROLES]).toEqual(["user", "assistant", "system", "tool"])
  })

  it("passes canonical roles through unchanged", () => {
    for (const r of MESSAGE_ROLES) expect(normalizeRole(r)).toBe(r)
  })

  it("migrates legacy 'ai' to 'assistant'", () => {
    expect(normalizeRole("ai")).toBe("assistant")
    expect(normalizeRole("ai", "text")).toBe("assistant")
    expect(normalizeRole("ai", "code")).toBe("assistant")
  })

  it("migrates legacy 'ai' system notices to 'system'", () => {
    expect(normalizeRole("ai", "system")).toBe("system")
  })

  it("never attributes unknown/missing senders to a model", () => {
    expect(normalizeRole(undefined)).toBe("system")
    expect(normalizeRole("bot")).toBe("system")
    expect(normalizeRole(42)).toBe("system")
  })

  it("migrates roles in persisted localStorage state on load", () => {
    const state = normalizeLoadedState({
      frames: [
        {
          id: "f1",
          messages: [
            { id: "a", sender: "user", type: "text", content: "q", timestamp: "2026-11-14T00:00:00.000Z" },
            { id: "b", sender: "ai", type: "text", content: "r", timestamp: "2026-11-14T00:00:01.000Z" },
            { id: "c", sender: "ai", type: "system", content: "ack", timestamp: "2026-11-14T00:00:02.000Z" },
          ],
        },
      ],
    })
    expect(state.frames[0].messages.map((m) => m.sender)).toEqual(["user", "assistant", "system"])
    // content / ids untouched
    expect(state.frames[0].messages.map((m) => m.id)).toEqual(["a", "b", "c"])
    expect(state.frames[0].messages[1].rawContent).toBe("r")
  })

  it("frame templates emit no legacy 'ai' sender", () => {
    for (const t of frameTemplates) {
      const f = createFrameFromTemplate(t)
      for (const m of f.messages || []) expect(MESSAGE_ROLES).toContain(m.sender)
    }
  })
})
