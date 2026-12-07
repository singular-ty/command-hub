import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, describe, expect, it } from "vitest"
import { g18Root, g18Path, enginesPath, G18_DATA_ROOT_DEFAULT } from "@/lib/paths/data-roots"

const saved = { ...process.env }
afterEach(() => {
  process.env = { ...saved }
})

describe("AURORA data roots", () => {
  it("defaults to /g18/<name> when nothing is set and no /workspace alias exists", () => {
    const env = {} as unknown as NodeJS.ProcessEnv
    expect(G18_DATA_ROOT_DEFAULT).toBe("/g18")
    if (!fs.existsSync("/workspace/venice-vault")) expect(g18Root("venice-vault", env)).toBe("/g18/venice-vault")
    if (!fs.existsSync("/workspace/translilucense")) expect(g18Root("translilucense", env)).toBe("/g18/translilucense")
  })
  it("honours per-root env overrides and G18_DATA_ROOT", () => {
    expect(g18Root("vercel-v0", { VERCEL_V0_ROOT: "/x/v0" } as unknown as NodeJS.ProcessEnv)).toBe("/x/v0")
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "g18-"))
    expect(g18Root("translilucense", { G18_DATA_ROOT: tmp } as unknown as NodeJS.ProcessEnv)).toBe(path.posix.join(tmp, "translilucense"))
  })
  it("builds paths from env at call time", () => {
    process.env.VENICE_VAULT_ROOT = "/data/vv"
    expect(g18Path("venice-vault", "packs/A")).toBe("/data/vv/packs/A")
    process.env.ENGINES_ROOT = "/eng"
    expect(enginesPath("personas", "axios.yaml")).toBe("/eng/personas/axios.yaml")
  })
})
