import { afterEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_LANES, scopeAllowed } from "@/lib/shdl/constraint/lanes"

describe("F11: crown wildcard does not cover the restricted pool", () => {
  it("brain.pool:* allows ordinary pools but not brain.pool:restricted", () => {
    const crown = DEFAULT_LANES.find((l) => l.allowedMemoryScopes.includes("brain.pool:*"))!
    expect(crown).toBeTruthy()
    expect(scopeAllowed(crown, "brain.pool:focus")).toBe(true)
    expect(scopeAllowed(crown, "brain.pool:restricted")).toBe(false)
    const restricted = DEFAULT_LANES.find((l) => l.allowedMemoryScopes.includes("brain.pool:restricted"))!
    expect(scopeAllowed(restricted, "brain.pool:restricted")).toBe(true)
  })
})

describe("F14: symbolic memory has no silent plaintext fallback; tag length capped", () => {
  const env0 = { ...process.env }
  afterEach(() => {
    process.env = { ...env0 }
    vi.doUnmock("@/lib/privacy/localCrypto")
    vi.resetModules()
  })
  it("refuses to store when encryption is unavailable (unless explicitly opted in outside SECURE_MODE)", async () => {
    vi.resetModules()
    vi.doMock("@/lib/privacy/localCrypto", async (orig) => ({ ...(await orig<typeof import("@/lib/privacy/localCrypto")>()), isEncryptionAvailable: () => false }))
    process.env.S3V3N_SIGMA_MEMORY = "/nonexistent-should-not-be-written"
    const { storeSymbol } = await import("@/lib/sigma-lane/symbolicMemory")
    delete process.env.SYMBOLIC_MEMORY_ALLOW_PLAINTEXT
    expect(storeSymbol({ glyph: "g", lesson: "l" })).toMatchObject({ ok: false, error: expect.stringContaining("encryption_unavailable") })
    process.env.SYMBOLIC_MEMORY_ALLOW_PLAINTEXT = "1"
    process.env.SECURE_MODE = "1"
    expect(storeSymbol({ glyph: "g", lesson: "l" }).ok).toBe(false)
  })
  it("caps tag length at 64 and drops non-strings", async () => {
    vi.resetModules()
    const fs = await import("fs")
    const os = await import("os")
    const path = await import("path")
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "symmem-"))
    process.env.S3V3N_PRIVACY_KEY = "e".repeat(64)
    process.env.S3V3N_SIGMA_MEMORY = path.join(dir, "sigma-memory")
    const prevCwd = process.cwd()
    process.chdir(dir)
    try {
      const { storeSymbol, recallSymbols } = await import("@/lib/sigma-lane/symbolicMemory")
      const r = storeSymbol({ glyph: "tagtest", lesson: "lesson", tags: ["x".repeat(500), 7 as unknown as string, " ok "] })
      expect(r).toMatchObject({ ok: true, encrypted: true })
      const got = recallSymbols({ glyph: "tagtest", limit: 5 }).find((e: { glyph: string }) => e.glyph === "tagtest")
      expect(got?.tags).toEqual(["x".repeat(64), "ok"])
    } finally {
      process.chdir(prevCwd)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
