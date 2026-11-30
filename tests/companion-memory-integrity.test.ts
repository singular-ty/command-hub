import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { CompanionMemory, MemoryIntegrityError, memoryKey, readSealed, seal } from "@/lib/companion-ai/memory"

let dir = ""
const K1 = "1".repeat(64), K2 = "2".repeat(64)
const env = (k = K1) => ({ COMPANION_DATA_DIR: dir, COMPANION_MEMORY_KEY: k })
const f = (n: string) => path.join(dir, n)

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "mem-")) })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

function seedTurns(k = K1) {
  const m = new CompanionMemory(env(k))
  m.addTurn({ at: 1, role: "operator", channel: "chat", text: "hello" })
  m.persist()
}

describe("companion memory fail-closed (P0)", () => {
  it("missing files → truly empty memory", () => {
    const m = new CompanionMemory(env())
    expect(m.turns).toEqual([])
    expect(m.spiral.size()).toBe(0)
  })
  it("round trip with the right key", () => {
    seedTurns()
    expect(new CompanionMemory(env()).turns).toHaveLength(1)
  })
  it("wrong key → MemoryIntegrityError + quarantine copy, original untouched", () => {
    seedTurns()
    const before = fs.readFileSync(f("sessions.enc"), "utf8")
    let err: unknown
    try { new CompanionMemory(env(K2)) } catch (e) { err = e }
    expect(err).toBeInstanceOf(MemoryIntegrityError)
    expect((err as MemoryIntegrityError).code).toBe("decrypt_failed")
    expect(fs.readFileSync(f("sessions.enc"), "utf8")).toBe(before)
    expect(fs.readdirSync(dir).some((n) => n.includes(".corrupt-"))).toBe(true)
    expect(String((err as Error).message)).not.toContain(K2)
  })
  it("truncated file → error, not empty", () => {
    seedTurns()
    fs.writeFileSync(f("sessions.enc"), fs.readFileSync(f("sessions.enc"), "utf8").slice(0, 30))
    expect(() => new CompanionMemory(env())).toThrowError(MemoryIntegrityError)
  })
  it("garbage JSON inside a valid envelope → parse_failed", () => {
    fs.writeFileSync(f("learned.enc"), seal("{not json", memoryKey(env()).key))
    try { new CompanionMemory(env()); expect.unreachable() } catch (e) { expect((e as MemoryIntegrityError).code).toBe("parse_failed") }
  })
  it("readSealed: missing → fallback; garbage file → throws", () => {
    expect(readSealed(f("nope.enc"), memoryKey(env()).key, [] as number[])).toEqual([])
    fs.writeFileSync(f("x.enc"), "garbage")
    expect(() => readSealed(f("x.enc"), memoryKey(env()).key, [])).toThrow(MemoryIntegrityError)
  })
  it("no key + existing store → key_missing, and no key is generated", () => {
    seedTurns()
    expect(() => memoryKey({ COMPANION_DATA_DIR: dir })).toThrow(MemoryIntegrityError)
    expect(fs.existsSync(f("memory.key"))).toBe(false)
  })
  it("no write happens after a failed read", () => {
    seedTurns()
    const st = fs.statSync(f("sessions.enc"))
    const files = fs.readdirSync(dir).filter((n) => !n.includes(".corrupt-")).sort()
    expect(() => new CompanionMemory(env(K2))).toThrow()
    expect(() => new CompanionMemory(env(K2))).toThrow()
    expect(fs.statSync(f("sessions.enc")).mtimeMs).toBe(st.mtimeMs)
    expect(fs.readdirSync(dir).filter((n) => !n.includes(".corrupt-")).sort()).toEqual(files)
  })
})
