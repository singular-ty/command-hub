/**
 * .env.example must document every process.env.X / env.X the hub reads (excluding OS-provided
 * NODE_ENV/PATH/HOME/JAVA_HOME), so a launch can't silently miss a real variable.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, expect, it } from "vitest"
import fs from "fs"
import path from "path"

const ROOT = path.resolve(__dirname, "..")
const SCAN = ["app", "lib", "server", "components", "hooks", "modules", "middleware.ts"]
const OS_PROVIDED = new Set(["NODE_ENV", "PATH", "HOME", "JAVA_HOME"])

function walk(p: string, out: string[]) {
  if (!fs.existsSync(p)) return
  const st = fs.statSync(p)
  if (st.isFile()) {
    if (/\.(ts|tsx|mjs|js)$/.test(p)) out.push(p)
    return
  }
  for (const e of fs.readdirSync(p)) {
    if (e === "node_modules" || e === ".next" || e === "legacy" || e.startsWith(".")) continue
    walk(path.join(p, e), out)
  }
}

describe(".env.example coverage", () => {
  const documented = new Set(
    fs
      .readFileSync(path.join(ROOT, ".env.example"), "utf8")
      .split("\n")
      .map((l) => l.replace(/^#\s?/, "").match(/^([A-Z][A-Z0-9_]+)=/)?.[1])
      .filter(Boolean) as string[],
  )

  it("lists every env var read by hub code", () => {
    const files: string[] = []
    for (const s of SCAN) walk(path.join(ROOT, s), files)
    const used = new Set<string>()
    for (const f of files) {
      const src = fs.readFileSync(f, "utf8")
      for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) used.add(m[1])
      for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]{3,})\b/g)) used.add(m[1])
    }
    const missing = [...used].filter((k) => !OS_PROVIDED.has(k) && !documented.has(k)).sort()
    expect(missing).toEqual([])
    expect(used.size).toBeGreaterThan(150)
  })

  it("documents the launcher-critical variables", () => {
    for (const k of [
      "HUB_API_TOKEN",
      "COMMANDER_TOKEN_SECRET",
      "OLLAMA_OPS_MODEL",
      "BRAIN_OLLAMA_MODEL",
      "SYMTRAIN_ENGINES_DIR",
      "SYMTRAIN_PYTHON",
      "GLYPHSNAP_DATA_DIR",
      "IKY_OSINT_ENABLED",
      "SECURE_MODE",
      "HUB_OPEN_LAB",
      "HUB_LOCAL_DATA_DIR",
    ])
      expect(documented.has(k), k).toBe(true)
  })

  it("carries no real-looking secret values", () => {
    const lines = fs.readFileSync(path.join(ROOT, ".env.example"), "utf8").split("\n")
    const bad = lines.filter((l) => /^[A-Z][A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*="[^"]+"/.test(l))
    expect(bad).toEqual([])
  })
})
