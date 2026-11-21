import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

let dir: string
let harness: typeof import("@/lib/selfHealing/BuildShipHarness")

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "panel-harness-"))
  const dead = "http://127.0.0.1:9"
  for (const [k, v] of Object.entries({
    S3V3N_TEAM_BUS_DIR: path.join(dir, "team"),
    TWIN_INDEX_DIR: path.join(dir, "twin"),
    HUB_VAULT_BASE: path.join(dir, "vaults"),
    OLLAMA_BASE_URL: dead,
    GHOSTLIGHT_VAULT_URL: dead,
    GROQ_API_KEY: "",
    AI_GROQ_API_KEY: "",
    XAI_API_KEY: "",
    OPENAI_API_KEY: "",
    VENICE_API_KEY: "",
    BUILDSHIP_PANEL_URL: "",
  })) vi.stubEnv(k, v)
  vi.resetModules()
  ;(await import("@/lib/compute-fabric/store")).setFabricDataDirForTests(path.join(dir, "fabric"))
  harness = await import("@/lib/selfHealing/BuildShipHarness")
})
afterAll(() => {
  vi.unstubAllEnvs()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe("panel harness has no mock fallback", () => {
  it("returns no responses and names what every seat needs when nothing is reachable", async () => {
    const out = await harness.getPanelOutcome("recommend a fix for the failing job")
    expect(out.responses).toEqual([])
    expect(out.source).toBe("none")
    const seats = out.unavailable.map((u) => u.seat)
    for (const s of ["ollama", "axios", "twin-rag", "ghostlight-vault", "groq", "xai", "openai", "venice", "buildship"]) expect(seats).toContain(s)
    expect(out.unavailable.every((u) => u.needs || u.detail)).toBe(true)
    expect(await harness.getMultiModelResponses("x")).toEqual([])
  }, 60_000)

  it("source helpers report 'none' / NO_SEAT_ANSWERED instead of mock", () => {
    expect(harness.getPanelSource([])).toBe("none")
    expect(harness.getPrivacyMode([])).toBe("NO_SEAT_ANSWERED")
  })

  it("the module no longer contains the mock models or random confidences", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "lib/selfHealing/BuildShipHarness.ts"), "utf8")
    for (const banned of ["mockGPT", "echoAI", "ghostLM", "Math.random", "MOCK_ZERO_EGRESS"]) expect(src).not.toContain(banned)
    const panel = fs.readFileSync(path.join(process.cwd(), "lib/selfHealing/S3v3nPanel.ts"), "utf8")
    expect(panel).not.toContain("MOCK_ZERO_EGRESS")
    expect(panel).not.toContain("--demo")
  })
})
