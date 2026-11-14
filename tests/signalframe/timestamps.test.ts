import { describe, it, expect } from "vitest"
import {
  parseTimestamp,
  formatTimestamp,
  toIsoTimestamp,
  nowIso,
  TIMESTAMP_FALLBACK,
} from "@/lib/signalframe/timestamps"
import { normalizeLoadedState } from "@/lib/signalframe/normalize"

const ISO = "2026-11-14T07:08:09.000Z"

describe("parseTimestamp", () => {
  it("parses an ISO string", () => {
    expect(parseTimestamp(ISO)?.toISOString()).toBe(ISO)
  })
  it("accepts a Date instance (and copies it)", () => {
    const d = new Date(ISO)
    const p = parseTimestamp(d)
    expect(p?.toISOString()).toBe(ISO)
    expect(p).not.toBe(d)
  })
  it("accepts epoch milliseconds (number and numeric string)", () => {
    const ms = Date.parse(ISO)
    expect(parseTimestamp(ms)?.toISOString()).toBe(ISO)
    expect(parseTimestamp(String(ms))?.toISOString()).toBe(ISO)
  })
  it("returns null for malformed strings", () => {
    expect(parseTimestamp("not-a-date")).toBeNull()
    expect(parseTimestamp("")).toBeNull()
  })
  it("returns null for null / undefined / non-finite / objects", () => {
    expect(parseTimestamp(null)).toBeNull()
    expect(parseTimestamp(undefined)).toBeNull()
    expect(parseTimestamp(Number.NaN)).toBeNull()
    expect(parseTimestamp({})).toBeNull()
    expect(parseTimestamp(new Date("garbage"))).toBeNull()
  })
})

describe("formatTimestamp", () => {
  it("formats ISO string, Date and epoch without throwing", () => {
    for (const v of [ISO, new Date(ISO), Date.parse(ISO)]) {
      const s = formatTimestamp(v)
      expect(typeof s).toBe("string")
      expect(s).not.toBe(TIMESTAMP_FALLBACK)
      expect(s).not.toMatch(/Invalid/i)
    }
  })
  it("fails closed to a display-safe fallback", () => {
    expect(formatTimestamp("garbage")).toBe(TIMESTAMP_FALLBACK)
    expect(formatTimestamp(null)).toBe(TIMESTAMP_FALLBACK)
    expect(formatTimestamp(undefined, { fallback: "" })).toBe("")
  })
})

describe("toIsoTimestamp / nowIso", () => {
  it("canonicalises to ISO-8601", () => {
    expect(toIsoTimestamp(new Date(ISO))).toBe(ISO)
    expect(toIsoTimestamp("garbage")).toBeNull()
    expect(nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  })
})

describe("regression: message.timestamp.toLocaleTimeString is not a function", () => {
  it("persisted (JSON round-tripped) message renders a time without crashing", () => {
    const persisted = JSON.parse(
      JSON.stringify({
        frames: [
          {
            id: "frame-1",
            messages: [{ id: "m1", content: "hi", sender: "user", type: "text", timestamp: new Date(ISO) }],
            metadata: { lastActivity: new Date(ISO) },
          },
        ],
      }),
    )
    // After JSON round-trip the timestamp is a string — the original crash.
    const raw = persisted.frames[0].messages[0].timestamp
    expect(typeof raw).toBe("string")
    expect(() => (raw as unknown as Date).toLocaleTimeString()).toThrow(TypeError)

    // The fixed path: normalize on load, format via helper.
    const state = normalizeLoadedState(persisted)
    const m = state.frames[0].messages[0]
    expect(m.timestamp).toBe(ISO)
    expect(() => formatTimestamp(m.timestamp)).not.toThrow()
    expect(formatTimestamp(m.timestamp)).not.toBe(TIMESTAMP_FALLBACK)
    expect(state.frames[0].metadata.lastActivity).toBe(ISO)
  })

  it("malformed persisted timestamps are replaced with a valid ISO time, not dropped", () => {
    const state = normalizeLoadedState({
      frames: [
        {
          id: "frame-2",
          messages: [{ id: "m2", content: "x", sender: "user", type: "text", timestamp: "garbage" }],
          metadata: { lastActivity: null },
        },
      ],
    })
    expect(state.frames[0].messages).toHaveLength(1)
    expect(parseTimestamp(state.frames[0].messages[0].timestamp)).not.toBeNull()
    expect(parseTimestamp(state.frames[0].metadata.lastActivity)).not.toBeNull()
  })

  it("legacy epoch-number lastActivity is preserved as the same instant", () => {
    const ms = Date.parse(ISO)
    const state = normalizeLoadedState({ frames: [{ id: "f3", messages: [], metadata: { lastActivity: ms } }] })
    expect(state.frames[0].metadata.lastActivity).toBe(ISO)
  })

  it("preserves frame ids and activeFrameId", () => {
    const state = normalizeLoadedState({ frames: [{ id: "keep-me", messages: [] }], activeFrameId: "keep-me" })
    expect(state.frames[0].id).toBe("keep-me")
    expect(state.activeFrameId).toBe("keep-me")
  })

  it("garbage input yields an empty state instead of throwing", () => {
    expect(normalizeLoadedState(null).frames).toEqual([])
    expect(normalizeLoadedState("x").frames).toEqual([])
    expect(normalizeLoadedState({ frames: "nope" }).frames).toEqual([])
  })
})
