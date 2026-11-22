/**
 * SignalFrame mobile / stacked layout — pure geometry regressions.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect } from "vitest"
import {
  MOBILE_BREAKPOINT,
  TABLET_BREAKPOINT,
  MOBILE_CARD_MIN_H,
  MOBILE_CARD_MAX_H,
  deviceTypeFromWidth,
  stackMobile,
  tile,
  clampRect,
  GAP,
} from "@/lib/signalframe/window-geometry"

describe("deviceTypeFromWidth", () => {
  it("classifies mobile / tablet / desktop at the documented breakpoints", () => {
    expect(deviceTypeFromWidth(320)).toBe("mobile")
    expect(deviceTypeFromWidth(MOBILE_BREAKPOINT - 1)).toBe("mobile")
    expect(deviceTypeFromWidth(MOBILE_BREAKPOINT)).toBe("tablet")
    expect(deviceTypeFromWidth(TABLET_BREAKPOINT - 1)).toBe("tablet")
    expect(deviceTypeFromWidth(TABLET_BREAKPOINT)).toBe("desktop")
    expect(deviceTypeFromWidth(1440)).toBe("desktop")
  })
})

describe("stackMobile", () => {
  const ws = { width: 390, height: 700 }

  it("returns empty for zero frames", () => {
    expect(stackMobile(0, ws)).toEqual([])
  })

  it("full-width cards never overflow the workspace horizontally", () => {
    for (const n of [1, 2, 3, 5]) {
      const rects = stackMobile(n, ws)
      expect(rects).toHaveLength(n)
      for (const r of rects) {
        expect(r.x).toBe(GAP)
        expect(r.x + r.width).toBeLessThanOrEqual(ws.width)
        expect(r.width).toBe(ws.width - GAP * 2)
        expect(r.height).toBeGreaterThanOrEqual(MOBILE_CARD_MIN_H)
        expect(r.height).toBeLessThanOrEqual(MOBILE_CARD_MAX_H)
      }
    }
  })

  it("stacks vertically with a gap and no horizontal overlap", () => {
    const rects = stackMobile(3, ws)
    for (let i = 1; i < rects.length; i++) {
      expect(rects[i].y).toBeGreaterThanOrEqual(rects[i - 1].y + rects[i - 1].height)
      expect(rects[i].x).toBe(rects[0].x)
      expect(rects[i].width).toBe(rects[0].width)
    }
  })

  it("survives ultra-narrow widths without negative geometry", () => {
    const tiny = { width: 200, height: 400 }
    const rects = stackMobile(2, tiny)
    for (const r of rects) {
      expect(r.width).toBeGreaterThan(0)
      expect(r.height).toBeGreaterThan(0)
      expect(r.x).toBeGreaterThanOrEqual(0)
      expect(r.y).toBeGreaterThanOrEqual(0)
      expect(r.x + r.width).toBeLessThanOrEqual(tiny.width)
    }
  })

  it("tile('stack') delegates to stackMobile", () => {
    expect(tile("stack", 2, ws)).toEqual(stackMobile(2, ws))
  })
})

describe("clampRect on mobile workspace", () => {
  it("keeps a remembered desktop frame inside a shrunk mobile viewport", () => {
    const ws = { width: 360, height: 640 }
    const r = clampRect({ x: 400, y: 100, width: 520, height: 400 }, ws)
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(ws.width)
    expect(r.y + r.height).toBeLessThanOrEqual(ws.height)
  })
})
