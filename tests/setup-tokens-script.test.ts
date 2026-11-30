import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const SCRIPT = path.resolve(__dirname, "..", "scripts", "setup-tokens.sh")
let dir = ""
const run = (...args: string[]) => execFileSync("bash", [SCRIPT, "--env-file", path.join(dir, ".env.local"), ...args], { encoding: "utf8", env: { ...process.env, PATH: "/usr/bin:/bin" } })
const values = () => Object.fromEntries(fs.readFileSync(path.join(dir, ".env.local"), "utf8").trim().split("\n").map((l) => [l.split("=")[0], l.slice(l.indexOf("=") + 1)]))

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "tok-")) })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

describe("scripts/setup-tokens.sh", () => {
  it("creates both tokens, chmod 600, never prints values, and is idempotent", () => {
    const out1 = run()
    const v = values()
    expect(v.HUB_API_TOKEN).toMatch(/^[0-9a-f]{64}$/)
    expect(v.HUB_APPROVER_TOKEN).toMatch(/^[0-9a-f]{64}$/)
    expect(v.HUB_API_TOKEN).not.toBe(v.HUB_APPROVER_TOKEN)
    expect(fs.statSync(path.join(dir, ".env.local")).mode & 0o777).toBe(0o600)
    const out2 = run()
    expect(values()).toEqual(v)
    expect(out2).toMatch(/nothing changed/)
    for (const o of [out1, out2]) for (const t of Object.values(v)) expect(o).not.toContain(t)
  })
  it("keeps existing values, backs up before adding a missing one", () => {
    fs.writeFileSync(path.join(dir, ".env.local"), "OTHER=1\nHUB_API_TOKEN=keepme", { mode: 0o644 })
    const out = run()
    const v = values()
    expect(v.HUB_API_TOKEN).toBe("keepme")
    expect(v.OTHER).toBe("1")
    expect(v.HUB_APPROVER_TOKEN).toMatch(/^[0-9a-f]{64}$/)
    expect(out).not.toContain(v.HUB_APPROVER_TOKEN)
    expect(fs.readdirSync(dir).some((f) => f.startsWith(".env.local.bak."))).toBe(true)
    expect(fs.statSync(path.join(dir, ".env.local")).mode & 0o777).toBe(0o600)
  })
  it("--rotate --yes replaces only that key without printing it; --copy without a clipboard prints no value", () => {
    run()
    const before = values()
    const out = run("--rotate", "HUB_API_TOKEN", "--yes")
    const after = values()
    expect(after.HUB_API_TOKEN).not.toBe(before.HUB_API_TOKEN)
    expect(after.HUB_APPROVER_TOKEN).toBe(before.HUB_APPROVER_TOKEN)
    expect(out).not.toContain(after.HUB_API_TOKEN)
    const copy = run("--copy", "api")
    expect(copy).not.toContain(after.HUB_API_TOKEN)
  })
})
