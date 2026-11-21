import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { buildKnowledgeIndex, explain, firstParagraph, parseStatusTable, searchKnowledge } from "@/lib/companion-assistant/knowledge"

describe("companion knowledge index (real repo files)", () => {
  const idx = buildKnowledgeIndex(process.cwd())

  it("indexes the hub's real module manifests, registry, status table, maturity registry and docs", () => {
    const manifests = fs.readdirSync("modules").filter((d) => fs.existsSync(path.join("modules", d, "module.json")))
    expect(idx.counts.module).toBe(manifests.length)
    const reg = JSON.parse(fs.readFileSync("public/registry/modules.json", "utf8")) as { modules: unknown[] }
    expect(idx.counts["registry-module"]).toBe(reg.modules.length)
    expect(idx.counts["route-status"]).toBeGreaterThan(0)
    expect(idx.counts.system).toBeGreaterThan(0)
    expect(idx.counts.doc).toBeGreaterThan(0)
    expect(idx.missingSources).toEqual([])
  })

  it("explains a module with its verbatim manifest description and source path", () => {
    const manifest = JSON.parse(fs.readFileSync("modules/compute/module.json", "utf8")) as { description: string }
    const ex = explain(idx, "what does compute do")
    expect(ex.found).toBe(true)
    const hit = ex.excerpts.find((e) => e.source === "modules/compute/module.json")
    expect(hit?.text).toBe(manifest.description)
    expect(ex.text).toContain("source: modules/compute/module.json")
  })

  it("every excerpt text appears verbatim in its source file", () => {
    for (const q of ["NEX", "SignalFrame", "Ghostlight Vault", "compute fabric"]) {
      for (const e of explain(idx, q).excerpts) {
        const src = fs.readFileSync(e.source, "utf8")
        if (e.kind === "module" || e.kind === "registry-module") {
          expect(JSON.stringify(JSON.parse(src))).toContain(JSON.stringify(e.text).slice(1, -1))
        } else if (e.kind === "doc") {
          // first paragraph lines are joined with spaces; each original line must be present
          for (const piece of e.text.split(/(?<=[.!?])\s+/).slice(0, 2)) expect(src.replace(/\s+/g, " ")).toContain(piece.replace(/\s+/g, " "))
        }
      }
    }
  })

  it("refuses to describe something with no source", () => {
    const ex = explain(idx, "zzqx-nonexistent-module-qq")
    expect(ex.found).toBe(false)
    expect(ex.excerpts).toHaveLength(0)
    expect(ex.text).toMatch(/won't describe/)
  })
})

describe("companion knowledge parsers", () => {
  it("parses the module status table", () => {
    const md = "x\n\n| Module | Route | Status | What's needed |\n|---|---|---|---|\n| Home | `/` | Working | |\n| Shodan | `/intelligence/shodan` | Works with key SHODAN | key |\n\ntext"
    expect(parseStatusTable(md)).toEqual([
      { module: "Home", route: "/", status: "Working", needed: "" },
      { module: "Shodan", route: "/intelligence/shodan", status: "Works with key SHODAN", needed: "key" },
    ])
  })

  it("takes the first paragraph, skipping headings and code fences", () => {
    expect(firstParagraph("# T\n\n```\ncode\n```\n\nLine one\nline two.\n\nNext")).toBe("Line one line two.")
    expect(firstParagraph("# T\n\n**Designed by:** someone\n\nReal description here.")).toBe("Real description here.")
  })

  it("ranks exact key matches first in a temp index", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ca-know-"))
    fs.mkdirSync(path.join(root, "modules", "alpha"), { recursive: true })
    fs.writeFileSync(path.join(root, "modules", "alpha", "module.json"), JSON.stringify({ id: "alpha", name: "Alpha Thing", description: "Alpha does A.", route: "/alpha" }))
    fs.mkdirSync(path.join(root, "modules", "beta"), { recursive: true })
    fs.writeFileSync(path.join(root, "modules", "beta", "module.json"), JSON.stringify({ id: "beta", name: "Beta", description: "Mentions alpha in passing.", route: "/beta" }))
    const idx = buildKnowledgeIndex(root)
    const hits = searchKnowledge(idx, "alpha")
    expect(hits[0].entry.id).toBe("module:alpha")
    expect(hits[0].exact).toBe(true)
    expect(idx.missingSources).toContain("public/registry/modules.json")
    fs.rmSync(root, { recursive: true, force: true })
  })
})
