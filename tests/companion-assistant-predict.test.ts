import { describe, expect, it } from "vitest"
import {
  HOUR_MS,
  SequenceModel,
  analyzeDaily,
  analyzeRhythm,
  analyzeSequence,
  dftCoefficient,
  dftPower,
  hourlySeries,
  localHour,
} from "@/lib/companion-assistant/predict"

const T0 = Date.UTC(2026, 10, 1, 0, 0, 0) // 2026-11-01 00:00 UTC

describe("DFT math", () => {
  it("matches hand-computed coefficients for [1, 0, -1, 0]", () => {
    const p = dftPower([1, 0, -1, 0])
    expect(p.map((b) => b.k)).toEqual([0, 1, 2])
    expect(p[0].power).toBeCloseTo(0, 10)
    expect(p[1].power).toBeCloseTo(4, 10) // X1 = 2
    expect(p[2].power).toBeCloseTo(0, 10)
    expect(p[1].periodHours).toBe(4)
  })

  it("recovers amplitude and phase of a pure cosine", () => {
    const n = 24
    const x = Array.from({ length: n }, (_, t) => 3 * Math.cos((2 * Math.PI * t) / n - Math.PI / 3))
    const c = dftCoefficient(x, 1)
    expect((2 / n) * Math.hypot(c.re, c.im)).toBeCloseTo(3, 10)
    expect(Math.atan2(c.im, c.re)).toBeCloseTo(-Math.PI / 3, 10)
  })

  it("satisfies Parseval's theorem", () => {
    const x = [3, 1, 4, 1, 5, 9, 2, 6]
    const n = x.length
    const full = Array.from({ length: n }, (_, k) => {
      const c = dftCoefficient(x, k)
      return c.re * c.re + c.im * c.im
    })
    expect(full.reduce((a, b) => a + b, 0) / n).toBeCloseTo(x.reduce((a, b) => a + b * b, 0), 9)
  })
})

describe("activity rhythm (Fourier)", () => {
  it("refuses to report a spectrum on too little data", () => {
    const r = analyzeRhythm([T0, T0 + HOUR_MS])
    expect(r.status).toBe("insufficient_data")
  })

  it("finds a 24 h period when activity happens every day at the same hours", () => {
    const ts: number[] = []
    for (let d = 0; d < 15; d++) for (const h of [9, 10, 21]) ts.push(T0 + (d * 24 + h) * HOUR_MS + 60_000)
    const r = analyzeRhythm(ts)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.events).toBe(45)
    // every top peak sits at 24 h or one of its harmonics (12, 8, 6 … h)
    for (const p of r.peaks) expect(Math.abs(p.periodHours - 24 / Math.round(24 / p.periodHours))).toBeLessThan(0.3)
    expect(r.dailyShare).toBeGreaterThan(0.9)
    expect(r.weeklyShare).not.toBeNull()
  })

  it("reports low daily share for activity with no daily rhythm", () => {
    // one event every 7 hours: period 7 h, not a divisor of 24
    const ts = Array.from({ length: 60 }, (_, i) => T0 + i * 7 * HOUR_MS)
    const r = analyzeRhythm(ts)
    if (r.status !== "ok") throw new Error("expected ok")
    // a spike train has equal power at 7 h and its harmonics (3.5, 2.33 h); every top peak is one of them
    for (const p of r.peaks) expect(Math.abs(p.periodHours - 7 / Math.round(7 / p.periodHours))).toBeLessThan(0.1)
    expect(r.dailyShare).toBeLessThan(0.2)
  })

  it("hourly series bins events and fills gaps with zeros", () => {
    const s = hourlySeries([T0, T0 + 10, T0 + 3 * HOUR_MS])
    expect(s.counts).toEqual([2, 0, 0, 1])
  })
})

describe("daily profile", () => {
  it("uses getTimezoneOffset semantics for local hour", () => {
    expect(localHour(T0 + 14 * HOUR_MS, 300)).toBe(9) // 14:00 UTC = 09:00 ET (UTC-5)
    expect(localHour(T0 + 2 * HOUR_MS, 300)).toBe(21)
  })

  it("puts the peak at the hour the user is actually active (ET)", () => {
    const ts: number[] = []
    for (let d = 0; d < 10; d++) ts.push(T0 + (d * 24 + 14) * HOUR_MS, T0 + (d * 24 + 14) * HOUR_MS + 600_000) // 09:00 ET
    const r = analyzeDaily(ts, 300, T0 + 5 * HOUR_MS)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.histogram[9]).toBe(20)
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(20)
    expect(r.peakHour).toBeCloseTo(9, 6)
    expect(r.topHours[0]).toBe(9)
    expect(r.nextLikelyHour).toBe(9)
    expect(r.dailyAmplitude).toBeCloseTo(2, 6) // a single spike: |X1| = 20, mean = 20/24 → (2/24)*20/(20/24) = 2
  })

  it("needs at least 10 events", () => {
    expect(analyzeDaily([T0], 300).status).toBe("insufficient_data")
  })
})

describe("sequence model", () => {
  it("computes exact maximum-likelihood probabilities with order-2 context", () => {
    const m = SequenceModel.fit(["a", "b", "c", "a", "b", "c", "a", "b", "d"], 2)
    const p = m.predict(["a", "b"])
    expect(p.order).toBe(2)
    expect(p.support).toBe(3)
    expect(p.predictions[0]).toEqual({ key: "c", p: 0.6667, count: 2 })
    expect(p.predictions[1]).toEqual({ key: "d", p: 0.3333, count: 1 })
  })

  it("backs off to order 1 and then to unigram when context is unseen", () => {
    const m = SequenceModel.fit(["a", "b", "a", "c"], 2)
    expect(m.predict(["z", "a"]).order).toBe(1)
    const u = m.predict(["z", "z"])
    expect(u.order).toBe(0)
    expect(u.predictions[0]).toEqual({ key: "a", p: 0.5, count: 2 })
  })

  it("online evaluation is measured, and beats the frequency baseline on a periodic routine", () => {
    const keys: string[] = []
    for (let i = 0; i < 10; i++) keys.push("command:heimdall_health", "explain:compute", "chat")
    const r = analyzeSequence(keys)
    if (r.status !== "ok") throw new Error("expected ok")
    expect(r.evaluation.evaluated).toBe(29)
    expect(r.next.predictions[0].key).toBe("command:heimdall_health")
    expect(r.evaluation.top1Accuracy).toBeGreaterThan(r.evaluation.baselineTop1Accuracy)
    expect(r.evaluation.top1Accuracy).toBeGreaterThan(0.85)
  })

  it("does not predict on fewer than 10 keys", () => {
    expect(analyzeSequence(["a", "b"]).status).toBe("insufficient_data")
  })
})
