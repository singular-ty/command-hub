/**
 * Phase 1 read-only companion tools (marketplace, phone/voice, Device Bridge, docs, models).
 * Uses real loaders or an honest not-available result. Asserts no secrets or raw phone numbers
 * leak into tool output. Does not exercise write/exec tools or change grants doctrine.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cai-ro-"))
process.env.COMPANION_DATA_DIR = tmp
process.env.AUDIT_LOG_DIR = path.join(tmp, "audit")
process.env.ECHONEXUS_DATA_DIR = path.join(tmp, "enx")
process.env.PHONE_SUITE_DATA_DIR = path.join(tmp, "phone")
process.env.PHONE_STT_URL = "http://127.0.0.1:1"
// presence-only: values must never appear in tool output
process.env.TWILIO_AUTH_TOKEN = "test-twilio-auth-token-LEAKME-9f3a"
process.env.ELEVENLABS_API_KEY = "sk-test-elevenlabs-LEAKME-notreal"
process.env.PHONE_OPERATOR_NUMBERS = "+15555550100"
process.env.PHONE_OPERATOR_PIN = "91374628"

const P = await import("@/lib/companion-ai/permissions")
const A = await import("@/lib/companion-ai/actions")
const R = await import("@/lib/companion-ai/readonly-status")
const store = await import("@/lib/companion/store")

const SECRET_SAMPLES = [
  "test-twilio-auth-token-LEAKME-9f3a",
  "sk-test-elevenlabs-LEAKME-notreal",
  "91374628",
  "+15555550100",
  "5555550100",
  "37.7749",
  "-122.4194",
]

function dump(x: unknown): string {
  return JSON.stringify(x)
}

const NUM_HASH = /\bnum:[0-9a-f]{8}\b/i

function assertNoSecrets(x: unknown) {
  const text = dump(x)
  for (const s of SECRET_SAMPLES) {
    expect(text, `leaked ${s}`).not.toContain(s)
  }
  assertNoNumHash(x)
}

function assertNoNumHash(x: unknown) {
  expect(dump(x), "no 8-hex num: hash in companion output").not.toMatch(NUM_HASH)
}

/** Output may include the last two digits only — never a longer run of the input number. */
function assertOnlyLastTwoDigits(output: string, input: string) {
  const digits = input.replace(/\D/g, "")
  expect(output).not.toContain(input)
  if (digits.length > 2) {
    expect(output).not.toContain(digits)
    for (let i = 0; i <= digits.length - 3; i++) {
      const run = digits.slice(i, i + 3)
      expect(output, `leaked more than last 2 digits: ${run}`).not.toContain(run)
    }
    expect(output).toContain(`•••-••${digits.slice(-2)}`)
  }
}

beforeEach(() => {
  P.revokeAll()
  try {
    fs.unlinkSync(path.join(tmp, "actions.json"))
  } catch {
    /* none */
  }
  store._resetCompanionStoreForTests()
  fs.mkdirSync(process.env.PHONE_SUITE_DATA_DIR!, { recursive: true, mode: 0o700 })
})

afterEach(() => {
  store._resetCompanionStoreForTests()
})

const READONLY_NEW = [
  "marketplace.status",
  "phone.status",
  "voice.status",
  "bridge.status",
  "docs.status",
  "models.status",
] as const

describe("phase 1 read-only tool registry", () => {
  it("registers the new tools on hub.observe or data.read (no write/exec caps)", () => {
    for (const name of READONLY_NEW) {
      expect(A.TOOLS[name], name).toBeTruthy()
      expect(["hub.observe", "data.read"]).toContain(A.TOOLS[name].cap)
    }
    expect(A.TOOLS["docs.list"]?.cap).toBe("data.read")
    expect(A.TOOLS["docs.read"]?.cap).toBe("data.read")
    const catalog = A.toolCatalogForPrompt()
    for (const name of READONLY_NEW) expect(catalog).toContain(name)
  })

  it("refuses every new tool while the capability is off", async () => {
    for (const name of READONLY_NEW) {
      const r = await A.submitProposal({ tool: name, args: {}, why: "probe" }, "test")
      expect(r.status, name).toBe("refused")
    }
  })
})

describe("marketplace.status", () => {
  it("loads the real bundled index (or an honest not-available error)", async () => {
    P.setGrant("hub.observe", "auto")
    const r = await A.submitProposal({ tool: "marketplace.status", args: {} }, "test")
    expect(["done", "failed"]).toContain(r.status)
    const result = r.result as Record<string, unknown>
    expect(result).toBeTruthy()
    assertNoSecrets(result)
    if (result.ok) {
      expect(result.available).toBe(true)
      expect(result.source).toBe("bundled")
      expect(Array.isArray(result.modules)).toBe(true)
      expect(Number(result.moduleCount)).toBeGreaterThan(0)
      const sig = result.signature as { verified?: boolean; status?: string; keySource?: string }
      expect(sig).toBeTruthy()
      expect(typeof sig.verified).toBe("boolean")
      expect(sig.status).toBeTruthy()
    } else {
      expect(result.available).toBe(false)
      expect(String(result.error || "")).not.toHaveLength(0)
    }
  })
})

describe("phone.status and voice.status", () => {
  it("redacts phone numbers and never echoes env values", async () => {
    const dir = process.env.PHONE_SUITE_DATA_DIR!
    fs.writeFileSync(
      path.join(dir, "defense.json"),
      JSON.stringify({
        alerts: [
          {
            id: "alert1",
            at: "2026-11-29T00:00:00.000Z",
            kind: "burst",
            severity: "medium",
            number: "+15555550100",
            detail: "3 voice events from +15555550100 in 10 min",
          },
        ],
        geo: { "+15555550100": "US-CA" },
        events: {},
      }),
      { mode: 0o600 },
    )
    fs.writeFileSync(
      path.join(dir, "callers.json"),
      JSON.stringify({
        "+15555550100": {
          number: "+15555550100",
          isOperator: true,
          remember: "yes",
          turns: [],
          baseline: { n: 2 },
          firstSeen: "2026-11-01T00:00:00.000Z",
          lastSeen: "2026-11-29T00:00:00.000Z",
          calls: 4,
        },
      }),
      { mode: 0o600 },
    )

    P.setGrant("hub.observe", "auto")
    const phone = await A.submitProposal({ tool: "phone.status", args: {} }, "test")
    expect(phone.status).toBe("done")
    const result = phone.result as Record<string, unknown>
    expect(result.ok).toBe(true)
    expect(result.available).toBe(true)
    assertNoSecrets(result)
    const callers = result.callers as Array<{ number: string; calls: number; isOperator: boolean }>
    expect(callers).toHaveLength(1)
    expect(callers[0].number).toBe(R.maskPhone("+15555550100"))
    expect(callers[0].number).toBe("•••-••00")
    expect(callers[0].calls).toBe(4)
    expect(callers[0].isOperator).toBe(true)
    const alerts = result.alerts as Array<{ number: string; detail: string }>
    expect(alerts[0].number).toBe("•••-••00")
    assertOnlyLastTwoDigits(callers[0].number, "+15555550100")
    assertOnlyLastTwoDigits(alerts[0].detail, "+15555550100")
    const envSet = result.envSet as Record<string, Record<string, boolean>>
    expect(envSet.required_for_voice.TWILIO_AUTH_TOKEN).toBe(true)
    expect(envSet.voice_quality.ELEVENLABS_API_KEY).toBe(true)
    expect(result.tts).toEqual({ configured: true })

    const voice = await A.submitProposal({ tool: "voice.status", args: {} }, "test")
    expect(voice.status).toBe("done")
    const vs = voice.result as Record<string, unknown>
    expect(vs.ok).toBe(true)
    assertNoSecrets(vs)
    expect(vs.service).toBe("voice")
    const seats = vs.seats as Record<string, { configured?: boolean; badge?: string; id?: string }>
    expect(seats.browser?.id).toBe("browser")
    expect(typeof seats.lmnt?.configured).toBe("boolean")
    expect(typeof seats.whisper?.configured).toBe("boolean")
    expect(seats.nova?.badge).toBe("STUB")
  })
})

describe("bridge.status", () => {
  it("reports a live session without raw geo or the session ticket", async () => {
    const created = store.createSession({ role: "phone", label: "lab-cam" })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const tel = store.recordTelemetry(created.session.id, {
      geo: { lat: 37.7749, lon: -122.4194, accuracy: 8 },
      battery: { level: 0.8, charging: true },
      network: { type: "wifi", effectiveType: "4g" },
    })
    expect(tel.ok).toBe(true)

    P.setGrant("hub.observe", "auto")
    const r = await A.submitProposal({ tool: "bridge.status", args: {} }, "test")
    expect(r.status).toBe("done")
    const result = r.result as Record<string, unknown>
    expect(result.ok).toBe(true)
    expect(result.available).toBe(true)
    expect(result.liveSessionCount).toBe(1)
    const sessions = result.sessions as Array<{ label: string; telemetry: { hasGeo: boolean; battery: unknown } }>
    expect(sessions[0].label).toBe("lab-cam")
    expect(sessions[0].telemetry.hasGeo).toBe(true)
    expect(sessions[0].telemetry.battery).toEqual({ level: 0.8, charging: true })
    assertNoSecrets(result)
    if (created.ok) {
      expect(dump(result)).not.toContain(created.ticket)
    }
    expect(Array.isArray(result.openTargets)).toBe(true)
  })
})

describe("docs.status and models.status", () => {
  it("lists real MCP permitted roots; docs/ is present in this checkout", async () => {
    P.setGrant("data.read", "auto")
    const r = await A.submitProposal({ tool: "docs.status", args: {} }, "test")
    expect(r.status).toBe("done")
    const result = r.result as { ok: boolean; permitted_roots: string[]; roots: Array<{ path: string; available: boolean; kind?: string; entries?: number }> }
    expect(result.ok).toBe(true)
    expect(result.permitted_roots).toContain("docs")
    const docs = result.roots.find((x) => x.path === "docs")
    expect(docs?.available).toBe(true)
    expect(docs?.kind).toBe("directory")
    expect((docs?.entries ?? 0)).toBeGreaterThan(0)
  })

  it("returns the real models catalog and an honest Ollama reachability flag", async () => {
    P.setGrant("hub.observe", "auto")
    const r = await A.submitProposal({ tool: "models.status", args: {} }, "test")
    expect(r.status).toBe("done")
    const result = r.result as {
      ok: boolean
      available: boolean
      ollama: { reachable: boolean; error: string | null }
      counts: { total: number }
      models: Array<{ id: string; installed: string }>
      note: string
    }
    expect(result.ok).toBe(true)
    expect(result.counts.total).toBeGreaterThan(0)
    expect(result.models.length).toBe(result.counts.total)
    if (result.ollama.reachable) {
      expect(result.available).toBe(true)
      expect(result.models.some((m) => m.installed === "installed" || m.installed === "missing")).toBe(true)
    } else {
      expect(result.available).toBe(false)
      expect(result.note.toLowerCase()).toMatch(/not reachable|unknown/)
      expect(result.models.every((m) => m.installed === "unknown" || m.installed === "not_applicable")).toBe(true)
    }
    assertNoSecrets(result)
  })
})

describe("maskPhone", () => {
  it("shows only the last 2 digits; empty or short input is •••", () => {
    expect(R.maskPhone("+15555550147")).toBe("•••-••47")
    expect(R.maskPhone("1 (555) 555-0147")).toBe("•••-••47")
    expect(R.maskPhone("")).toBe("•••")
    expect(R.maskPhone("5")).toBe("•••")
    assertOnlyLastTwoDigits(R.maskPhone("+15555550147"), "+15555550147")
    const scrubbed = R.scrubPhonesInText("call +15555550147 now")
    expect(scrubbed).toBe("call •••-••47 now")
    assertOnlyLastTwoDigits(scrubbed, "+15555550147")
  })

  it("gives the same mask to two numbers that share their last 2 digits (no hash)", () => {
    const a = R.maskPhone("+15555550147")
    const b = R.maskPhone("+19999999147")
    expect(a).toBe("•••-••47")
    expect(b).toBe(a)
    assertOnlyLastTwoDigits(a, "+15555550147")
    assertOnlyLastTwoDigits(b, "+19999999147")
  })

  it("leaves no 8-hex num: pattern in companion tool output", async () => {
    expect(R.scrubPhonesInText("old num:e2bd2ffe leftover")).not.toMatch(NUM_HASH)
    P.setGrant("hub.observe", "auto")
    P.setGrant("data.read", "auto")
    for (const tool of [
      "marketplace.status",
      "phone.status",
      "voice.status",
      "bridge.status",
      "docs.status",
      "models.status",
    ]) {
      const r = await A.submitProposal({ tool, args: {} }, "test")
      expect(r.status, tool).toBe("done")
      assertNoNumHash(r.result)
      assertNoNumHash(r)
    }
  })
})
