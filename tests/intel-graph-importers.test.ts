/** Intel graph importers against REAL repo data (Tumbleweed CSVs) + DB-search fixtures. Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. */
import { describe, it, expect, afterAll, beforeAll } from "vitest"
import fs from "fs"
import path from "path"
import { importDbSearchJson, importDbSearchSql, importOsintSeed, importTumbleweed } from "@/lib/intel-graph/importers"
import { emptyGraph, mergeInto } from "@/lib/intel-graph/merge"
import { putJsonDoc, deleteJsonDoc } from "@/lib/db-search/store"
import { writeSqliteFixture } from "@/lib/db-search/sql"

const FIX = path.join(process.cwd(), "local-data", "db-search", "sqlite", "intel-graph-fixture.db")
let docId = ""

beforeAll(() => {
  const r = putJsonDoc({ name: "intel-graph-test.json", raw: JSON.stringify({ users: [{ email: "lead@acme.io", handle: "acmeops" }, { email: "x@acme.io" }] }) })
  if (r.ok) docId = r.meta.id
  writeSqliteFixture(FIX, "CREATE TABLE people (email TEXT, domain TEXT); INSERT INTO people VALUES ('lead@acme.io','acme.io'),('z@other.net','other.net');")
})
afterAll(() => {
  if (docId) deleteJsonDoc(docId)
  if (fs.existsSync(FIX)) fs.unlinkSync(FIX)
  delete process.env.DB_SEARCH_SQLITE_PATH
})

describe("importTumbleweed (real corpus in data/tumbleweed)", () => {
  it("imports entities and relations with provenance props", () => {
    const r = importTumbleweed()
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nodes.length).toBeGreaterThan(600)
    expect(r.edges.length).toBeGreaterThan(300)
    expect(r.nodes.every((n) => n.source === "tumbleweed" && n.props?.tumbleweed_id)).toBe(true)
    const g = mergeInto(emptyGraph(), r.nodes, r.edges).graph
    expect(g.nodes.some((n) => n.type === "organization")).toBe(true)
    expect(g.edges.length).toBeGreaterThan(300)
  })
  it("filters by mention count", () => {
    const all = importTumbleweed()
    const top = importTumbleweed({ minMentions: 100 })
    expect(all.ok && top.ok).toBe(true)
    if (all.ok && top.ok) expect(top.nodes.length).toBeLessThan(all.nodes.length)
  })
  it("reports missing corpus honestly", () => {
    process.env.INTEL_GRAPH_TUMBLEWEED_DIR = "/nonexistent-dir"
    const r = importTumbleweed()
    delete process.env.INTEL_GRAPH_TUMBLEWEED_DIR
    expect(r).toMatchObject({ ok: false, error: "tumbleweed_missing" })
  })
})

describe("importDbSearchJson", () => {
  it("imports primitive and object matches linked to the document", () => {
    const r = importDbSearchJson({ docId, expression: "$..email" })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nodes.filter((n) => n.type === "email").map((n) => n.value).sort()).toEqual(["lead@acme.io", "x@acme.io"])
    expect(r.edges.every((e) => e.label === "contains")).toBe(true)
    const o = importDbSearchJson({ docId, expression: "$.users[*]", valueKey: "email" })
    expect(o.ok && o.nodes.find((n) => n.value === "lead@acme.io")?.props?.handle).toBe("acmeops")
  })
  it("errors honestly on unknown doc / no matches", () => {
    expect(importDbSearchJson({ docId: "nope", expression: "$" })).toMatchObject({ ok: false, error: "not_found" })
    expect(importDbSearchJson({ docId, expression: "$.missing" })).toMatchObject({ ok: false, error: "no_matches" })
  })
})

describe("importDbSearchSql", () => {
  it("imports rows and link column edges from a real sqlite DB", async () => {
    process.env.DB_SEARCH_SQLITE_PATH = FIX
    const r = await importDbSearchSql({ sql: "SELECT email, domain FROM people", dialect: "sqlite", valueColumn: "email", linkColumn: "domain", edgeLabel: "works at" })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nodes.some((n) => n.type === "domain" && n.value === "other.net")).toBe(true)
    expect(r.edges.map((e) => e.target)).toContain("domain:acme.io")
  })
  it("returns no_db_configured when nothing is set", async () => {
    delete process.env.DB_SEARCH_SQLITE_PATH
    const fb = path.join(process.cwd(), "local-data", "db-search", "sqlite", "default.db")
    const had = fs.existsSync(fb)
    if (had) fs.renameSync(fb, fb + ".bak")
    try {
      const r = await importDbSearchSql({ sql: "SELECT 1 AS v", valueColumn: "v" })
      expect(r).toMatchObject({ ok: false, error: "no_db_configured", status: 503 })
    } finally {
      if (had) fs.renameSync(fb + ".bak", fb)
    }
  })
})

describe("importOsintSeed", () => {
  it("classifies the selector and attaches launcher links, no lookup", async () => {
    const r = await importOsintSeed("example.org")
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.nodes[0]).toMatchObject({ type: "domain", value: "example.org", source: "osint" })
    expect(Object.keys(r.nodes[0].props || {}).some((k) => k.startsWith("pivot:"))).toBe(true)
  })
})
