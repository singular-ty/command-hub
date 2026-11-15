import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { gateTool, isDestructiveTool } from "@/lib/nex/tools"
import { mintCommanderToken } from "@/lib/security/commander-token"

describe("NEX tool gate", () => {
  beforeEach(() => {
    process.env.COMMANDER_TOKEN_SECRET = "test-secret-not-real-0123456789abcdef"
    delete process.env.BLACKFRAME_MODE
  })
  afterEach(() => delete process.env.COMMANDER_TOKEN_SECRET)

  it("denies a destructive tool without a Commander token", () => {
    expect(isDestructiveTool("purge_context")).toBe(true)
    const denied = gateTool("purge_context", {})
    expect(denied.allowed).toBe(false)
    expect(denied.result?.status).toBe("denied")
    expect(denied.result?.detail).toMatch(/Commander token/i)
    expect(denied.result?.commanderApproved).toBe(false)
  })

  it("does not treat a client boolean as approval", () => {
    const denied = gateTool("heimdall_approve_restart", {})
    expect(denied.allowed).toBe(false)
    expect(denied.result?.status).toBe("denied")
  })

  it("passes the gate for a registered read-only tool via authorize(\"read\")", () => {
    const ok = gateTool("fabric_snapshot", {})
    expect(ok.allowed).toBe(true)
  })

  it("allows a destructive tool only with a token bound to that action and target autonomy", () => {
    const bad = mintCommanderToken({ action: "something-else", target: "autonomy" })
    expect(gateTool("purge_context", { commanderToken: bad }).allowed).toBe(false)
    const ok = mintCommanderToken({ action: "purge_context", target: "autonomy" })
    expect(gateTool("purge_context", { commanderToken: ok }).allowed).toBe(true)
  })
})
