import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { handleAssistantMessage } from "@/lib/companion-assistant/assistant"
import { buildKnowledgeIndex } from "@/lib/companion-assistant/knowledge"
import { readActivity } from "@/lib/companion-assistant/consent"
import { mintCommanderToken } from "@/lib/security/commander-token"
import type { NexTurn } from "@/lib/nex"

let dir = ""
let env: Record<string, string | undefined> = {}
const knowledge = buildKnowledgeIndex(process.cwd())

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ca-gate-"))
  env = { COMPANION_ASSISTANT_DATA_DIR: dir }
  process.env.COMMANDER_TOKEN_SECRET = "test-secret-not-real-0123456789abcdef"
  delete process.env.BLACKFRAME_MODE
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
  delete process.env.COMMANDER_TOKEN_SECRET
})

describe("companion → NEX command gating (real NEX gate)", () => {
  it("denies a destructive command without a Commander token", async () => {
    const r = await handleAssistantMessage({ userId: "op", text: "/purge" }, { env, knowledge })
    expect(r.intent).toBe("command")
    expect(r.ok).toBe(false)
    expect(r.tool).toMatchObject({ name: "purge_context", status: "denied", destructive: true, commanderApproved: false })
    expect(r.reply).toMatch(/Commander token/)
  })

  it("denies destructive-looking unknown verbs without a token", async () => {
    for (const text of ["/delete everything", "/reset", "/kill heimdall", "/overwrite config"]) {
      const r = await handleAssistantMessage({ userId: "op", text }, { env, knowledge })
      expect(r.tool?.status).toBe("denied")
      expect(r.tool?.destructive).toBe(true)
    }
  })

  it("rejects a token bound to a different action", async () => {
    const wrong = mintCommanderToken({ action: "heimdall_approve_restart", target: "autonomy" })
    const r = await handleAssistantMessage({ userId: "op", text: "/purge", commanderToken: wrong }, { env, knowledge })
    expect(r.tool?.status).toBe("denied")
  })

  it("rejects a forged token", async () => {
    const r = await handleAssistantMessage({ userId: "op", text: "/purge", commanderToken: "eyJ2IjoxfQ.forged" }, { env, knowledge })
    expect(r.tool?.status).toBe("denied")
  })

  it("passes the gate with a token bound to the action (then NEX reports it has no handler — nothing is faked)", async () => {
    const ok = mintCommanderToken({ action: "purge_context", target: "autonomy" })
    const r = await handleAssistantMessage({ userId: "op", text: "/purge", commanderToken: ok }, { env, knowledge })
    expect(r.tool?.detail).not.toMatch(/requires a verified Commander token/)
    expect(r.tool?.detail).toMatch(/no handler/)
    expect(r.ok).toBe(false)
  })

  it("a Commander token cannot be replayed", async () => {
    const ok = mintCommanderToken({ action: "purge_context", target: "autonomy" })
    await handleAssistantMessage({ userId: "op", text: "/purge", commanderToken: ok }, { env, knowledge })
    const again = await handleAssistantMessage({ userId: "op", text: "/purge", commanderToken: ok }, { env, knowledge })
    expect(again.tool?.status).toBe("denied")
  })

  it("denies an unregistered non-destructive verb", async () => {
    const r = await handleAssistantMessage({ userId: "op", text: "/teleport" }, { env, knowledge })
    expect(r.tool?.status).toBe("denied")
    expect(r.tool?.detail).toMatch(/not a registered NEX tool/)
  })

  it("routes a read-only command to the NEX tool with the user's token", async () => {
    const runTool = vi.fn(async (name: string) => ({
      name,
      ok: true,
      status: "ok" as const,
      destructive: false,
      commanderApproved: false,
      governorConsulted: true,
      detail: "2 service(s) probed",
    }))
    const r = await handleAssistantMessage({ userId: "op", text: "/health", commanderToken: null }, { env, knowledge, runTool })
    expect(runTool).toHaveBeenCalledWith("heimdall_health", {}, { commanderToken: null })
    expect(r.ok).toBe(true)
  })
})

describe("companion turn wiring", () => {
  it("explain answers from hub sources and chat goes to NEX; nothing recorded without consent", async () => {
    const ex = await handleAssistantMessage({ userId: "op", text: "what is compute?" }, { env, knowledge })
    expect(ex.intent).toBe("explain")
    expect(ex.sources?.some((s) => s.source === "modules/compute/module.json")).toBe(true)
    expect(ex.recorded).toEqual({ recorded: false, reason: "learn_mode_off" })

    const turn = { id: "t1", reply: null, error: "no_route: no local model", model: { name: null, runtime: null, nodeId: null } } as unknown as NexTurn
    const chat = await handleAssistantMessage({ userId: "op", text: "hello there" }, { env, knowledge, nexTurn: async () => turn })
    expect(chat.ok).toBe(false)
    expect(chat.reply).toBe("NEX could not answer: no_route: no local model")
    expect(readActivity("op", env)).toEqual([])
  })

  it("records timing + key after /learn on, and /predict reports insufficient data honestly", async () => {
    let t = Date.UTC(2026, 10, 15, 14)
    const now = () => (t += 60_000)
    await handleAssistantMessage({ userId: "op", text: "/learn on" }, { env, knowledge, now })
    await handleAssistantMessage({ userId: "op", text: "what is compute?" }, { env, knowledge, now })
    const ev = readActivity("op", env)
    expect(ev).toHaveLength(1)
    expect(ev[0]).toMatchObject({ intent: "explain", key: "explain:compute" })
    expect(ev[0].text).toBeUndefined()
    const p = await handleAssistantMessage({ userId: "op", text: "/predict", tzOffsetMinutes: 300 }, { env, knowledge, now })
    expect(p.prediction?.events).toBe(1)
    expect(p.prediction?.sequence.status).toBe("insufficient_data")
    expect(p.reply).toMatch(/needs 10 requests \(have 1\)/)
  })

  it("voice turns are not recorded unless voice consent is on", async () => {
    await handleAssistantMessage({ userId: "op", text: "/learn on" }, { env, knowledge })
    const v = await handleAssistantMessage({ userId: "op", text: "what is nex", channel: "voice" }, { env, knowledge })
    expect(v.recorded).toEqual({ recorded: false, reason: "voice_consent_off" })
    await handleAssistantMessage({ userId: "op", text: "/learn voice on" }, { env, knowledge })
    const v2 = await handleAssistantMessage({ userId: "op", text: "what is nex", channel: "voice" }, { env, knowledge })
    expect(v2.recorded).toEqual({ recorded: true })
  })

  it("/forget removes the profile", async () => {
    await handleAssistantMessage({ userId: "op", text: "/learn on" }, { env, knowledge })
    await handleAssistantMessage({ userId: "op", text: "what is nex" }, { env, knowledge })
    const f = await handleAssistantMessage({ userId: "op", text: "/forget" }, { env, knowledge })
    expect(f.reply).toMatch(/Deleted/)
    expect(readActivity("op", env)).toEqual([])
    expect(f.consent?.learn).toBe(false)
  })
})
