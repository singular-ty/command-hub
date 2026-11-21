import { describe, it, expect } from "vitest"
import { logsFromIds } from "@/components/hub/ironmirror-logs"

describe("IRONMIRROR logs from IDS", () => {
  it("keeps medium+ detections, real timestamps, no resonance value", () => {
    const rows = logsFromIds([
      { id: "abc123", ts: "2026-11-15T07:00:00Z", severity: "high", source: "api-auth", message: "Unauthorized access attempt (blocked)" },
      { id: "boot", ts: "2026-11-15T07:00:01Z", severity: "info", source: "ids-status", message: "online" },
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ classification: "HIGH", core_status: "BLOCKED", logged_at: "2026-11-15T07:00:00Z", resonance_integrity: null })
  })
})
