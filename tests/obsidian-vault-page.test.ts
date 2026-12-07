/**
 * /obsidian-vault reads the real on-disk vault (/api/live/vault). Guards against the old hardcoded
 * sample notes coming back, and tests the pure vault-view helpers.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { extractTags, extractWikiLinks, filterNotes, noteTitle, vaultNotes, type VaultItem } from "@/lib/live/vault-view"

const page = fs.readFileSync(path.join(process.cwd(), "app/vault/obsidian/page.tsx"), "utf8")

describe("obsidian-vault page", () => {
  it("fetches /api/live/vault and has an honest unavailable state", () => {
    expect(page).toContain('fetch("/api/live/vault"')
    expect(page).toContain("VAULT NOT CONFIGURED / UNAVAILABLE")
  })
  it("contains none of the old fabricated notes", () => {
    for (const s of ["Mock vault data", "Field Theory Notes", "Harmonic Frequencies", "quantum substrate", "/Users/s3v3n/Documents/Obsidian"]) {
      expect(page).not.toContain(s)
    }
  })
})

describe("vault-view helpers", () => {
  const items: VaultItem[] = [
    { name: "Ideas", rel: "Ideas", type: "directory", modified: "2026-11-20T00:00:00Z" },
    { name: "a.md", rel: "Ideas/a.md", type: "file", size: 10, modified: "2026-11-21T00:00:00Z" },
    { name: "b.png", rel: "b.png", type: "file", size: 5, modified: "2026-11-23T00:00:00Z" },
    { name: "Welcome.md", rel: "Welcome.md", type: "file", size: 20, modified: "2026-11-22T00:00:00Z" },
  ]
  it("lists only markdown/text notes, newest first", () => {
    expect(vaultNotes(items).map((i) => i.rel)).toEqual(["Welcome.md", "Ideas/a.md"])
    expect(noteTitle({ name: "Welcome.md" })).toBe("Welcome")
    expect(filterNotes(vaultNotes(items), "idea").map((i) => i.rel)).toEqual(["Ideas/a.md"])
  })
  it("parses tags (body + frontmatter) and wikilinks from real content", () => {
    const md = "---\ntags: [ops, \"recon\"]\n---\n# Title\nSee [[Target One|alias]] and [[Two#h]] #field-notes and #ops.\nhttp://x/#anchor"
    expect(extractTags(md).sort()).toEqual(["field-notes", "ops", "recon"])
    expect(extractWikiLinks(md)).toEqual(["Target One", "Two"])
    expect(extractTags("# Heading only")).toEqual([])
  })
})
