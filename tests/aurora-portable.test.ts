import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import * as ec from "../scripts/portable/aurora-envcrypt.mjs"

const FAST = { N: 2 ** 14, r: 8, p: 1 }
const PASS = "correct horse battery staple"

describe("AURORA PORTABLE env.enc", () => {
  it("round-trips KEY=VALUE text and never stores plaintext", () => {
    const text = "HUB_API_TOKEN=aaa\nXAI_API_KEY=xyz-secret\n"
    const blob = ec.encryptEnv(text, PASS, FAST)
    expect(blob).not.toContain("xyz-secret")
    expect(blob).not.toContain("HUB_API_TOKEN")
    const j = JSON.parse(blob)
    expect(j.format).toBe("aurora-env-v1")
    expect(j.cipher).toBe("aes-256-gcm")
    expect(ec.decryptEnv(blob, PASS)).toBe(text)
  })
  it("rejects a wrong passphrase and tampering", () => {
    const blob = ec.encryptEnv("A=1\n", PASS, FAST)
    expect(() => ec.decryptEnv(blob, PASS + "x")).toThrow(/wrong passphrase/)
    const j = JSON.parse(blob)
    const ct = Buffer.from(j.ct, "base64")
    ct[0] ^= 1
    expect(() => ec.decryptEnv({ ...j, ct: ct.toString("base64") }, PASS)).toThrow(/wrong passphrase/)
  })
  it("refuses short passphrases and absurd KDF params", () => {
    expect(() => ec.encryptEnv("A=1", "short", FAST)).toThrow(/at least/)
    const j = JSON.parse(ec.encryptEnv("A=1", PASS, FAST))
    expect(() => ec.decryptEnv({ ...j, N: 2 ** 30 }, PASS)).toThrow(/out of range/)
  })
  it("parses env files like hub-start.sh (no eval, quotes, export, comments)", () => {
    const env = ec.parseEnv('# c\nexport A="x y"\nB=\'q\'\nC=\nbad-key=1\nD=a=b\n')
    expect(env).toEqual({ A: "x y", B: "q", D: "a=b" })
  })
  it("drops burned keys and host paths, keeps everything else", () => {
    const { kept, dropped } = ec.filterEnv(
      { SHODAN_API_KEY: "s", SIGBOOT_KEY: "k", XAI_API_KEY: "x", G18_DATA_ROOT: "/home/s3v3n/data", EVIDENCE_ROOT: "C:\\ev", OLLAMA_OPS_MODEL: "m", AUDIT_LOG_DIR: "relative/dir" },
      { stripHostPaths: true },
    )
    expect(Object.keys(kept).sort()).toEqual(["AUDIT_LOG_DIR", "OLLAMA_OPS_MODEL", "XAI_API_KEY"])
    expect(dropped.burned.sort()).toEqual(["SHODAN_API_KEY", "SIGBOOT_KEY"])
    expect(dropped.hostPath.sort()).toEqual(["EVIDENCE_ROOT", "G18_DATA_ROOT"])
  })
  it("generates distinct missing tokens without overwriting present ones", () => {
    const { env, added } = ec.addMissingTokens({ HUB_API_TOKEN: "keep" })
    expect(env.HUB_API_TOKEN).toBe("keep")
    expect(added).toEqual(["HUB_MINT_TOKEN", "HUB_APPROVER_TOKEN", "COMMANDER_TOKEN_SECRET", "AURORA_HUB_KEY"])
    expect(ec.tokenCollisions(env)).toEqual([])
    expect(ec.tokenCollisions({ HUB_API_TOKEN: "a", HUB_MINT_TOKEN: "a" })).toEqual(["HUB_API_TOKEN=HUB_MINT_TOKEN"])
  })
})

describe("AURORA PORTABLE packaging", () => {
  const root = path.resolve(__dirname, "..")
  it("next.config only switches to standalone when AURORA_PORTABLE=1", () => {
    const s = fs.readFileSync(path.join(root, "next.config.mjs"), "utf8")
    expect(s).toMatch(/process\.env\.AURORA_PORTABLE === "1"[\s\S]*output: "standalone"/)
  })
  it("launcher forces loopback + secure mode and never ships plaintext env", () => {
    const boot = fs.readFileSync(path.join(root, "scripts/portable/aurora-boot.mjs"), "utf8")
    expect(boot).toContain('HOSTNAME: "127.0.0.1"')
    expect(boot).toContain('SECURE_MODE: "1"')
    expect(boot).toContain('HUB_OPEN_LAB: "0"')
    expect(boot).toContain("delete process.env.AURORA_ENV_PASSPHRASE")
    const build = fs.readFileSync(path.join(root, "scripts/portable/build-portable.sh"), "utf8")
    expect(build).toContain("REFUSING: secret-looking files")
    expect(build).toMatch(/verify "\$NODE_SUMS"/)
    expect(build).toMatch(/verify "\$OLLAMA_SUMS"/)
  })
  it("model catalog lists only abliterated chat models (plus the embedder)", () => {
    const cat = JSON.parse(fs.readFileSync(path.join(root, "scripts/portable/models.json"), "utf8"))
    for (const m of cat.models) {
      if (/embed/.test(m.tag)) continue
      expect(m.tag).toMatch(/abliterat/)
      expect(m.gb).toBeGreaterThan(0)
    }
    expect(cat.models.map((m: { tag: string }) => m.tag)).toContain(cat.default)
  })
})
