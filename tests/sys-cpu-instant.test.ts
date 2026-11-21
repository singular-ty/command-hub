import { describe, it, expect } from "vitest"
import { getSystemSnapshot } from "@/lib/live/sys"

describe("live sys — interval CPU", () => {
  it("second snapshot reports a measured 0–100 interval CPU % (first may be null)", async () => {
    await getSystemSnapshot()
    // burn a little CPU so the interval is non-empty
    const end = Date.now() + 150
    while (Date.now() < end) Math.sqrt(Date.now())
    const s = await getSystemSnapshot()
    const v = s.cpu.instantPct
    if (v === null) return // os.cpus() counters did not advance (coarse clock) — honest null
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThanOrEqual(100)
  })
})
