import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  forgetUser,
  readActivity,
  readConsent,
  recordActivity,
  setConsent,
  storageSummary,
  userDir,
  userKey,
} from "@/lib/companion-assistant/consent"

let dir = ""
let env: Record<string, string | undefined> = {}
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ca-consent-"))
  env = { COMPANION_ASSISTANT_DATA_DIR: dir }
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("companion consent gating", () => {
  it("defaults to everything OFF and writes nothing", () => {
    const c = readConsent("alice", env)
    expect(c).toMatchObject({ learn: false, voice: false, storeText: false, updatedAt: null })
    const r = recordActivity("alice", { channel: "chat", intent: "chat", key: "chat:hello", text: "hello" }, env)
    expect(r).toEqual({ recorded: false, reason: "learn_mode_off" })
    expect(fs.existsSync(userDir("alice", env))).toBe(false)
    expect(readActivity("alice", env)).toEqual([])
  })

  it("only a literal true opts in", () => {
    expect(setConsent("alice", { learn: "yes" }, env).learn).toBe(false)
    expect(setConsent("alice", { learn: 1 }, env).learn).toBe(false)
    expect(setConsent("alice", { learn: true }, env).learn).toBe(true)
  })

  it("records timing + intent after opt-in, text only with storeText", () => {
    setConsent("alice", { learn: true }, env, 1000)
    expect(recordActivity("alice", { at: 2000, channel: "chat", intent: "explain", key: "explain:nex", text: "what is nex" }, env).recorded).toBe(true)
    expect(readActivity("alice", env)).toEqual([{ at: 2000, channel: "chat", intent: "explain", key: "explain:nex" }])
    setConsent("alice", { storeText: true }, env)
    recordActivity("alice", { at: 3000, channel: "console", intent: "command", key: "command:heimdall_health", text: "/health" }, env)
    expect(readActivity("alice", env)[1].text).toBe("/health")
  })

  it("voice capture needs its own consent on top of learn mode", () => {
    setConsent("alice", { voice: true }, env)
    expect(readConsent("alice", env).voice).toBe(false) // voice without learn is refused
    setConsent("alice", { learn: true }, env)
    expect(recordActivity("alice", { channel: "voice", intent: "chat", key: "chat:x" }, env)).toEqual({ recorded: false, reason: "voice_consent_off" })
    setConsent("alice", { voice: true }, env)
    expect(recordActivity("alice", { channel: "voice", intent: "chat", key: "chat:x" }, env).recorded).toBe(true)
  })

  it("turning learn off stops capture immediately and clears voice/text", () => {
    setConsent("alice", { learn: true, voice: true, storeText: true }, env)
    const off = setConsent("alice", { learn: false }, env)
    expect(off).toMatchObject({ learn: false, voice: false, storeText: false })
    expect(recordActivity("alice", { channel: "chat", intent: "chat", key: "chat:y" }, env).recorded).toBe(false)
    expect(off.history.length).toBe(2)
  })

  it("profiles are per user and forget deletes the user's directory", () => {
    setConsent("alice", { learn: true }, env)
    setConsent("bob", { learn: true }, env)
    recordActivity("alice", { channel: "chat", intent: "chat", key: "chat:a" }, env)
    recordActivity("bob", { channel: "chat", intent: "chat", key: "chat:b" }, env)
    expect(userKey("alice")).not.toBe(userKey("bob"))
    expect(userKey(" Alice ")).toBe(userKey("alice"))
    expect(storageSummary("alice", env)).toMatchObject({ exists: true, events: 1 })
    const f = forgetUser("alice", env)
    expect(f.deleted).toBe(true)
    expect(fs.existsSync(userDir("alice", env))).toBe(false)
    expect(readConsent("alice", env).learn).toBe(false)
    expect(readActivity("bob", env)).toHaveLength(1)
  })

  it("a corrupt consent file fails closed", () => {
    fs.mkdirSync(userDir("eve", env), { recursive: true })
    fs.writeFileSync(path.join(userDir("eve", env), "consent.json"), "{not json")
    expect(readConsent("eve", env).learn).toBe(false)
    expect(recordActivity("eve", { channel: "chat", intent: "chat", key: "k" }, env).recorded).toBe(false)
  })
})
