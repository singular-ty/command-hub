import { describe, expect, it } from "vitest"
import path from "node:path"
import { describeLegacyModule, firstDocComment, formatBytes, humanName, importSpecifiers, scanLegacyModules, NOT_RECORDED } from "@/lib/modules/legacy-scan"

describe("legacy-scan", () => {
  it("parses import specifiers", () => {
    const src = `"use client"\nimport { useState } from "react"\nimport type { X } from "@/lib/x"\nimport "./side.css"\nimport Foo from '../foo'\n`
    expect(importSpecifiers(src)).toEqual(["react", "@/lib/x", "./side.css", "../foo"])
  })
  it("reads the first doc comment and names", () => {
    expect(firstDocComment("/**\n * Hello world\n * @param x\n */")).toBe("Hello world")
    expect(firstDocComment("const a = 1")).toBeNull()
    expect(humanName("OSINTDashboard.tsx")).toBe("OSINT Dashboard")
    expect(humanName("LiamERD.tsx")).toBe("Liam ERD")
    expect(formatBytes(512)).toBe("512 B")
    expect(formatBytes(2048)).toBe("2.0 KB")
  })
  it("describes a module from its file only, no invented fields", () => {
    const m = describeLegacyModule("Foo.tsx", 'import x from "react"\nimport y from "./y"', { size: 3000, mtime: new Date("2026-01-02T00:00:00Z") }, [])
    expect(m.status).toBe("available")
    expect(m.dependencies).toEqual(["react"])
    expect(m.version).toBe(NOT_RECORDED)
    expect(m.author).toBe(NOT_RECORDED)
    expect(m.compatibility).toEqual([])
    expect(m.size).toBe("2.9 KB")
    expect(describeLegacyModule("Foo.tsx", "", { size: 1, mtime: new Date() }, ["app/x/page.tsx"]).status).toBe("mounted")
  })
  it("scans the real legacy directory and finds route imports", () => {
    const r = scanLegacyModules(path.resolve(__dirname, ".."))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.modules.length).toBeGreaterThan(5)
    const erd = r.modules.find((m) => m.id === "LiamERD")
    expect(erd?.routes).toContain("app/intelligence/erd/page.tsx")
    expect(erd?.status).toBe("mounted")
  })
})
