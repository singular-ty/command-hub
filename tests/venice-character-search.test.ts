/** Character search over the real packs committed in data/venice-characters (no fixtures). */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { NextRequest } from "next/server"
import { searchCharacterPacks, sourcePresence } from "@/lib/venice/characters"
import { GET } from "@/app/api/venice/characters/route"
import { useTestHubToken } from "./helpers/hub-auth"

describe("Venice character search", () => {
  it("empty query lists every pack on disk", () => {
    const dirs = fs.readdirSync(path.join(process.cwd(), "data", "venice-characters"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()
    expect(searchCharacterPacks("").map((r) => r.pack.id).sort()).toEqual(dirs)
  })

  it("ranks alias/name matches above digest-only matches", () => {
    const r = searchCharacterPacks("eye of truth")
    expect(r[0].pack.id).toBe("axios-vedic")
    expect(r[0].matched).toContain("aliases")
    expect(r.map((x) => x.pack.id)).toContain("heimdallr")
  })

  it("matches digest text and returns a snippet from it", () => {
    const r = searchCharacterPacks("bearer token")
    const g = r.find((x) => x.pack.id === "ghostlight")
    expect(g?.matched).toContain("digest")
    expect(g?.snippet?.toLowerCase()).toContain("token")
  })

  it("returns nothing for a query no pack contains", () => {
    expect(searchCharacterPacks("qqzzxxnonexistent")).toEqual([])
  })

  it("source presence is a real filesystem check", () => {
    const here = sourcePresence(["package.json", "/definitely/not/here.md"])
    expect(here).toEqual({ present: 1, total: 2 })
  })

  it("API returns ranked results with score, matched fields and source presence", async () => {
    const j = await (await GET(new NextRequest("http://hub.local/api/venice/characters?q=heimdall", { headers: useTestHubToken() }))).json()
    expect(j.ok).toBe(true)
    expect(j.results[0].id).toBe("heimdallr")
    expect(j.results[0].score).toBeGreaterThan(0)
    expect(j.results[0].sourcesTotal).toBeGreaterThan(0)
    expect(j.packs[0].id).toBe("heimdallr")
  })
})
