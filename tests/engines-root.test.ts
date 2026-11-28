/**
 * ENGINES_ROOT resolution + axios status honesty.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { NextRequest } from "next/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useTestHubToken } from "./helpers/hub-auth"

const env = { ...process.env }

beforeEach(() => {
  process.env = { ...env }
  delete process.env.ENGINES_ROOT
  delete process.env.HEIMDALL_ENGINES_ROOT
  vi.resetModules()
})
afterEach(() => {
  process.env = { ...env }
})

describe("resolveEnginesRoot", () => {
  it("defaults to /workspace/singular-ty-engines", async () => {
    const { resolveEnginesRoot, ENGINES_ROOT_DEFAULT } = await import("@/lib/engines/root")
    expect(resolveEnginesRoot()).toBe(ENGINES_ROOT_DEFAULT)
    expect(ENGINES_ROOT_DEFAULT).toBe("/workspace/singular-ty-engines")
  })

  it("prefers ENGINES_ROOT over HEIMDALL_ENGINES_ROOT", async () => {
    process.env.HEIMDALL_ENGINES_ROOT = "/tmp/heimdall-alias"
    process.env.ENGINES_ROOT = "/tmp/engines-preferred"
    const { resolveEnginesRoot } = await import("@/lib/engines/root")
    expect(resolveEnginesRoot()).toBe("/tmp/engines-preferred")
  })

  it("falls back to HEIMDALL_ENGINES_ROOT alias", async () => {
    process.env.HEIMDALL_ENGINES_ROOT = "/tmp/heimdall-only"
    const { resolveEnginesRoot } = await import("@/lib/engines/root")
    expect(resolveEnginesRoot()).toBe("/tmp/heimdall-only")
  })

  it("override argument wins", async () => {
    process.env.ENGINES_ROOT = "/tmp/env"
    const { resolveEnginesRoot } = await import("@/lib/engines/root")
    expect(resolveEnginesRoot("/tmp/override")).toBe("/tmp/override")
  })
})

describe("resolveEnginesPython", () => {
  it("reports venvPresent false when .venv is missing (no fake health)", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "eng-novenv-"))
    try {
      const { resolveEnginesPython } = await import("@/lib/engines/root")
      const py = resolveEnginesPython(root)
      expect(py.venvPresent).toBe(false)
      expect(py.venvPath).toBe(path.join(root, ".venv", "bin", "python"))
      expect(["system", "path"]).toContain(py.source)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it("prefers .venv when present", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "eng-venv-"))
    try {
      const bin = path.join(root, ".venv", "bin")
      fs.mkdirSync(bin, { recursive: true })
      const venvPy = path.join(bin, "python")
      fs.writeFileSync(venvPy, "#!/bin/sh\n")
      fs.chmodSync(venvPy, 0o755)
      const { resolveEnginesPython } = await import("@/lib/engines/root")
      const py = resolveEnginesPython(root)
      expect(py.venvPresent).toBe(true)
      expect(py.source).toBe("venv")
      expect(py.python).toBe(venvPy)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("axios status route uses ENGINES_ROOT", () => {
  it("surfaces engines_root + missing venv honestly", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "axios-root-"))
    try {
      fs.writeFileSync(path.join(root, "STATUS.md"), "**As of:** test\n| **AXIOS** | partial |\n")
      process.env.ENGINES_ROOT = root
      const { GET } = await import("@/app/api/engines/axios/status/route")
      const res = await GET(new NextRequest("http://hub.local/api/engines/axios/status", { headers: useTestHubToken() }))
      const j = await res.json()
      expect(j.ok).toBe(true)
      expect(j.engines_root).toBe(root)
      expect(j.engines_checkout_present).toBe(true)
      expect(j.venv.present).toBe(false)
      expect(j.venv.bootstrap).toMatch(/python3 -m venv/)
      expect(j.lattice_sync).toBe(false)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })
})
