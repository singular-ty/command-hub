/**
 * SignalFrame test harness (vitest, node environment).
 *
 * Scope: pure SignalFrame logic only (lib/signalframe/*, types, hook helpers
 * that are exported as plain functions). No DOM, no network. Browser/UI
 * regressions (drag, resize, mobile) are a later phase.
 *
 * This first file pins existing window-geometry behaviour so later fixes can
 * prove they did not change it.
 */
import { describe, it, expect } from "vitest"
import { clamp, clampRect, MIN_W, MIN_H, tile } from "@/lib/signalframe/window-geometry"

describe("signalframe harness · window-geometry baseline", () => {
  it("clamp bounds values", () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
  })

  it("clampRect keeps a frame inside the workspace and above min size", () => {
    const r = clampRect({ x: -50, y: -50, width: 10, height: 10 }, { width: 1000, height: 800 })
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.width).toBeGreaterThanOrEqual(MIN_W)
    expect(r.height).toBeGreaterThanOrEqual(MIN_H)
  })

  it("tile returns one rect per frame", () => {
    expect(tile("grid", 3, { width: 1200, height: 800 })).toHaveLength(3)
  })
})
