import { describe, expect, it } from "vitest"
import { gateTool, isDestructiveTool } from "@/lib/nex/tools"

describe("NEX tool gate", () => {
  it("denies a destructive tool without explicit Commander approval", () => {
    expect(isDestructiveTool("purge_context")).toBe(true)
    const denied = gateTool("purge_context", { commanderApproved: false })
    expect(denied.allowed).toBe(false)
    expect(denied.result?.status).toBe("denied")
    expect(denied.result?.detail).toMatch(/Commander approval/i)
    expect(denied.result?.commanderApproved).toBe(false)
  })

  it("does not treat a missing commanderApproved flag as approval", () => {
    const denied = gateTool("heimdall_approve_restart", {})
    expect(denied.allowed).toBe(false)
    expect(denied.result?.status).toBe("denied")
  })

  it("passes the gate for a registered read-only tool", () => {
    const ok = gateTool("fabric_snapshot", {})
    expect(ok.allowed).toBe(true)
  })

  it("allows a destructive tool only with commanderApproved === true", () => {
    const ok = gateTool("purge_context", { commanderApproved: true })
    expect(ok.allowed).toBe(true)
  })
})
