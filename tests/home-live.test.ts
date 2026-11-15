import { describe, it, expect } from "vitest"
import {
  sysCardsFromSnapshot,
  moduleRowsFromHealth,
  activityRowsFromTimeline,
  overallStatus,
} from "@/lib/dashboard/home-live"
import { getSystemSnapshot } from "@/lib/live/sys"

describe("home dashboard — system cards", () => {
  it("maps a real host snapshot (this machine) without inventing values", async () => {
    const snap = await getSystemSnapshot()
    const c = sysCardsFromSnapshot(JSON.parse(JSON.stringify(snap)))
    expect(c.available).toBe(true)
    expect(c.hostname).toBe(snap.hostname)
    expect(c.memoryPct).toBe(snap.memory.pct)
    expect(c.cpuPct).not.toBeNull()
    expect(c.cpuPct!).toBeGreaterThanOrEqual(0)
    expect(c.cpuPct!).toBeLessThanOrEqual(100)
  })

  it("first bandwidth sample is unknown (null), not zero", () => {
    const c = sysCardsFromSnapshot({ ok: true, cpu: {}, memory: {}, network: { rxMbps: 0, txMbps: 0, sampleMs: 0, ifaces: [] } })
    expect(c.rxMbps).toBeNull()
    expect(c.txMbps).toBeNull()
  })

  it("401 and errors produce an explicit reason and no numbers", () => {
    const a = sysCardsFromSnapshot({ ok: false, error: "unauthorized" }, 401)
    expect(a.available).toBe(false)
    expect(a.cpuPct).toBeNull()
    expect(a.reason).toMatch(/token/)
    const b = sysCardsFromSnapshot(null, 500)
    expect(b.available).toBe(false)
    expect(b.memoryPct).toBeNull()
  })
})

describe("home dashboard — modules + activity", () => {
  it("maps measured probes to rows and status", () => {
    const { rows } = moduleRowsFromHealth({
      ok: true,
      services: [
        { id: "ollama", label: "Ollama", status: "probed", reachable: true, detail: "ok" },
        { id: "compute-fabric", label: "Compute", status: "not_configured", reachable: false, detail: "" },
      ],
    })
    expect(rows.map((r) => r.status)).toEqual(["REACHABLE", "NOT CONFIGURED"])
    expect(overallStatus(rows)).toBe("SERVICES: 1/2 REACHABLE")
    expect(overallStatus([])).toBe("STATUS: UNKNOWN")
  })

  it("empty timeline is an explicit empty state", () => {
    const r = activityRowsFromTimeline({ ok: true, entries: [] })
    expect(r.rows).toEqual([])
    expect(r.reason).toMatch(/no audit events/)
    const d = activityRowsFromTimeline({ ok: false }, 401)
    expect(d.reason).toMatch(/unauthorized/)
  })

  it("renders recorded events only", () => {
    const r = activityRowsFromTimeline({
      ok: true,
      entries: [{ ts: "2026-11-15T07:00:00Z", source: "api-auth", action: "deny", allowed: false }],
    })
    expect(r.rows[0].event).toBe("api-auth · deny")
    expect(r.rows[0].type).toBe("warning")
  })
})
