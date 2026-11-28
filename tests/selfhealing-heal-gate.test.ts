/**
 * F3 / T8 — replay must pass BEFORE a heal is authorised; Commander token references the replay.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { authorizeHeal, patchHash, recordReplay, resetHealGate } from "@/lib/selfHealing/HealGate"
import { inferProposalCapabilities, resolveHealAction } from "@/lib/selfHealing/heal-actions"
import { simulateReplay } from "@/lib/selfHealing/Replay"
import { mintCommanderToken } from "@/lib/security/commander-token"

const proposal = { type: "issue_detection", input: "timeout in module X", analysis: { severity: "high", notes: "drift" }, action: "restart module x" }

beforeEach(() => {
  process.env.COMMANDER_TOKEN_SECRET = "test-secret-not-real-0123456789abcdef"
  resetHealGate()
})
afterEach(() => delete process.env.COMMANDER_TOKEN_SECRET)

describe("replay-before-heal (F3)", () => {
  it("simulateReplay is deterministic (same input → same result ×50)", async () => {
    const r = await Promise.all(Array.from({ length: 50 }, () => simulateReplay(proposal)))
    expect(new Set(r.map((x) => `${x.replayResult.success}|${x.replayResult.replayId}`)).size).toBe(1)
    expect(r[0].replayResult.simulated).toBe(true)
  })
  it("heal is refused without a prior passed replay for the same patch hash", () => {
    const h = patchHash(proposal)
    const t = mintCommanderToken({ action: "heal", target: `patch:${h}`, ref: "replay-none" })
    expect(authorizeHeal({ action: "heal", proposal, commanderToken: t, replayId: "replay-none" })).toMatchObject({ approved: false, error: "no_passed_replay" })
  })
  it("passed replay + token bound to patch hash and replay id → approved once", async () => {
    const rec = await recordReplay(proposal)
    expect(rec.passed).toBe(true)
    const t = mintCommanderToken({ action: "heal", target: `patch:${rec.patchHash}`, ref: rec.replayId })
    expect(authorizeHeal({ action: "heal", proposal, commanderToken: t, replayId: rec.replayId }).approved).toBe(true)
    const t2 = mintCommanderToken({ action: "heal", target: `patch:${rec.patchHash}`, ref: rec.replayId })
    expect(authorizeHeal({ action: "heal", proposal, commanderToken: t2, replayId: rec.replayId })).toMatchObject({ approved: false, error: "replay_already_used" })
  })
  it("token for a different patch, or a failed replay, is refused", async () => {
    const rec = await recordReplay(proposal)
    const other = { ...proposal, action: "drop database" }
    const t = mintCommanderToken({ action: "heal", target: `patch:${rec.patchHash}`, ref: rec.replayId })
    expect(authorizeHeal({ action: "heal", proposal: other, commanderToken: t, replayId: rec.replayId }).approved).toBe(false)
    const bad = await recordReplay({ type: "x" })
    expect(bad.passed).toBe(false)
    const tb = mintCommanderToken({ action: "heal", target: `patch:${bad.patchHash}`, ref: bad.replayId })
    expect(authorizeHeal({ action: "heal", proposal: { type: "x" }, commanderToken: tb, replayId: bad.replayId })).toMatchObject({ approved: false, error: "no_passed_replay" })
  })
  it("WorkflowPanel replays before it authorises (source order)", () => {
    // WorkflowPanel is unreachable and has fake detection/replay, so it sits in legacy/quarantine/.
    // The replay-before-authorise order is still enforced so a revived copy keeps it.
    const src = fs.readFileSync(path.join(process.cwd(), "legacy/quarantine/components/selfHealing/WorkflowPanel.tsx"), "utf8")
    const replayAt = src.indexOf('stage: "replay"')
    const healAt = src.indexOf('stage: "heal"')
    expect(replayAt).toBeGreaterThan(0)
    expect(healAt).toBeGreaterThan(replayAt)
    expect(src).not.toMatch(/from "@\/lib\/selfHealing\/Governor"/)
  })
})


const statusRead = { type: "status", analysis: { severity: "low", notes: "all green" }, action: "monitor" }
const sideEffectingMonitor = { type: "patch", analysis: {}, action: "restart worker" }

describe("heal-gate capability gate (F3 residual / N3)", () => {
  it("allowlisted read-only monitor passes without a Commander token (no prompt)", async () => {
    const rec = await recordReplay(statusRead)
    expect(rec.passed).toBe(true)
    const resolved = resolveHealAction("monitor", statusRead)
    expect(resolved).toMatchObject({ tokenExempt: true, handler: { id: "monitor.status_read" } })
    const r = authorizeHeal({ action: "monitor", proposal: statusRead, replayId: rec.replayId, commanderToken: null })
    expect(r).toMatchObject({ approved: true, error: null, reason: "Read-only action", handlerId: "monitor.status_read" })
  })

  it("monitor with a side-effecting payload is rejected without a token", async () => {
    const rec = await recordReplay(sideEffectingMonitor)
    expect(rec.passed).toBe(true)
    expect(inferProposalCapabilities(sideEffectingMonitor)).toContain("process_spawn")
    const resolved = resolveHealAction("monitor", sideEffectingMonitor)
    expect(resolved.tokenExempt).toBe(false)
    expect(resolved.handler).toBeNull() // name is not trusted; handler does not resolve
    const r = authorizeHeal({ action: "monitor", proposal: sideEffectingMonitor, replayId: rec.replayId, commanderToken: null })
    expect(r.approved).toBe(false)
    expect(r.error).toMatch(/Commander approval required/)
    expect(r).toMatchObject({ reason: "side_effects_require_token" })
  })

  it("unknown / unregistered action is rejected without a token", async () => {
    const proposal = { type: "issue_detection", analysis: { severity: "low" }, action: "frobnicate" }
    const rec = await recordReplay(proposal)
    expect(rec.passed).toBe(true)
    const resolved = resolveHealAction("frobnicate", proposal)
    expect(resolved).toMatchObject({ tokenExempt: false, handler: null, reason: "unknown_action" })
    const r = authorizeHeal({ action: "frobnicate", proposal, replayId: rec.replayId, commanderToken: null })
    expect(r.approved).toBe(false)
    expect(r.error).toMatch(/Commander approval required \(no_commander_token\)/)
  })

  it("token path still works for heal, for a side-effecting monitor, and for an unknown action", async () => {
    const recHeal = await recordReplay(proposal)
    const tHeal = mintCommanderToken({ action: "heal", target: `patch:${recHeal.patchHash}`, ref: recHeal.replayId })
    expect(authorizeHeal({ action: "heal", proposal, commanderToken: tHeal, replayId: recHeal.replayId })).toMatchObject({
      approved: true,
      reason: "Approved by verified Commander token",
    })

    // F3 residual: a token minted for the read-only NAME no longer approves a mutating proposal
    const recMon = await recordReplay(sideEffectingMonitor)
    const tMon = mintCommanderToken({ action: "monitor", target: `patch:${recMon.patchHash}`, ref: recMon.replayId })
    expect(authorizeHeal({ action: "monitor", proposal: sideEffectingMonitor, commanderToken: tMon, replayId: recMon.replayId })).toMatchObject({
      approved: false,
      error: expect.stringContaining("read_only_name_cannot_authorize_mutation"),
    })
    // …the operator resubmits under the real mutating name and mints for it
    const tPatch = mintCommanderToken({ action: "patch", target: `patch:${recMon.patchHash}`, ref: recMon.replayId })
    expect(authorizeHeal({ action: "patch", proposal: sideEffectingMonitor, commanderToken: tPatch, replayId: recMon.replayId }).approved).toBe(true)
    const tPatch2 = mintCommanderToken({ action: "patch", target: `patch:${recMon.patchHash}`, ref: recMon.replayId })
    expect(authorizeHeal({ action: "patch", proposal: sideEffectingMonitor, commanderToken: tPatch2, replayId: recMon.replayId })).toMatchObject({
      approved: false,
      error: "replay_already_used",
    })

    const unknown = { type: "issue_detection", analysis: { severity: "low" }, action: "frobnicate-v2" }
    const recU = await recordReplay(unknown)
    const tU = mintCommanderToken({ action: "frobnicate", target: `patch:${recU.patchHash}`, ref: recU.replayId })
    expect(authorizeHeal({ action: "frobnicate", proposal: unknown, commanderToken: tU, replayId: recU.replayId }).approved).toBe(true)
  })

  it("read-only monitor still requires a passed replay first (472a8f4 order preserved)", () => {
    const h = patchHash(statusRead)
    expect(authorizeHeal({ action: "monitor", proposal: statusRead, commanderToken: null, replayId: "replay-none" })).toMatchObject({
      approved: false,
      error: "no_passed_replay",
      patchHash: h,
    })
  })

  it("structured mutating fields (command / write) are not token-exempt under a monitor name", async () => {
    const withCmd = { type: "status", analysis: {}, action: "monitor", command: "systemctl restart worker" }
    const rec = await recordReplay(withCmd)
    expect(rec.passed).toBe(true)
    expect(inferProposalCapabilities(withCmd)).toContain("process_spawn")
    expect(authorizeHeal({ action: "monitor", proposal: withCmd, replayId: rec.replayId, commanderToken: null }).approved).toBe(false)

    const withWrite = { type: "status", analysis: {}, action: "monitor", filesToWrite: [{ path: "/tmp/x", body: "x" }] }
    const recW = await recordReplay(withWrite)
    expect(inferProposalCapabilities(withWrite)).toContain("fs_write")
    expect(authorizeHeal({ action: "monitor", proposal: withWrite, replayId: recW.replayId, commanderToken: null }).approved).toBe(false)
  })
})

describe("F3 residuals (Heimdall c09557b verification, exact payloads)", () => {
  it("nested payload.command under type:status / action:monitor is NOT token-exempt", async () => {
    const nested = { type: "status", action: "monitor", payload: { command: "systemctl restart worker" } }
    expect(resolveHealAction("monitor", nested).tokenExempt).toBe(false)
    const rec = await recordReplay(nested)
    expect(authorizeHeal({ action: "monitor", proposal: nested, replayId: rec.replayId, commanderToken: null }).approved).toBe(false)
  })
  it("capitalized 'Command' key is NOT token-exempt", async () => {
    const capital = { type: "status", action: "monitor", Command: "systemctl restart worker" }
    expect(resolveHealAction("monitor", capital).tokenExempt).toBe(false)
    const rec = await recordReplay(capital)
    expect(authorizeHeal({ action: "monitor", proposal: capital, replayId: rec.replayId, commanderToken: null }).approved).toBe(false)
  })
  it("side-effect verbs hidden in allowed text fields, arrays, and unknown analysis keys are not exempt", () => {
    expect(resolveHealAction("monitor", { type: "status", action: "monitor", notes: "then restart worker" }).tokenExempt).toBe(false)
    expect(resolveHealAction("monitor", { type: "status", action: "monitor", analysis: { steps: ["x"] } }).tokenExempt).toBe(false)
    expect(resolveHealAction("monitor", { type: "status", action: "monitor", analysis: { notes: { cmd: "x" } } }).tokenExempt).toBe(false)
    expect(resolveHealAction("monitor", { type: "status", action: "monitor", TYPE: "patch" }).tokenExempt).toBe(false)
  })
  it("a 'monitor' token approves only a monitor-shaped proposal, bound to the handler id", async () => {
    const prev = process.env.BLACKFRAME_MODE
    process.env.BLACKFRAME_MODE = "manual" // forces a token even for a read-only proposal
    try {
      const rec = await recordReplay(statusRead)
      const byName = mintCommanderToken({ action: "monitor", target: `patch:${rec.patchHash}`, ref: rec.replayId })
      expect(authorizeHeal({ action: "monitor", proposal: statusRead, commanderToken: byName, replayId: rec.replayId })).toMatchObject({ approved: false, error: expect.stringContaining("action_mismatch") })
      const byHandler = mintCommanderToken({ action: "monitor.status_read", target: `patch:${rec.patchHash}`, ref: rec.replayId })
      expect(authorizeHeal({ action: "monitor", proposal: statusRead, commanderToken: byHandler, replayId: rec.replayId })).toMatchObject({ approved: true, handlerId: "monitor.status_read" })
    } finally {
      if (prev === undefined) delete process.env.BLACKFRAME_MODE
      else process.env.BLACKFRAME_MODE = prev
    }
  })
})
