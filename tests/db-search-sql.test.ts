/**
 * SQL guard + sqlite runner tests for the DB Search Suite.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest"
import fs from "fs"
import path from "path"
import { assertReadOnlySearchSql } from "@/lib/db-search/sql-guard"
import { runSqliteQuery, writeSqliteFixture } from "@/lib/db-search/sql"
import { resolvePostgres, resolveSqlite } from "@/lib/db-search/connections"

const FIXTURE = path.join(process.cwd(), "local-data", "db-search", "sqlite", "test-fixture.db")

describe("assertReadOnlySearchSql", () => {
  it("allows SELECT / WITH / EXPLAIN / SHOW / VALUES", () => {
    expect(assertReadOnlySearchSql("SELECT 1")).toMatch(/^SELECT/i)
    expect(assertReadOnlySearchSql("WITH x AS (SELECT 1) SELECT * FROM x")).toMatch(/^WITH/i)
    expect(assertReadOnlySearchSql("EXPLAIN SELECT 1")).toMatch(/^EXPLAIN/i)
    expect(assertReadOnlySearchSql("SHOW search_path")).toMatch(/^SHOW/i)
    expect(assertReadOnlySearchSql("VALUES (1), (2)")).toMatch(/^VALUES/i)
  })
  it("blocks mutations and multi-statements", () => {
    expect(() => assertReadOnlySearchSql("DELETE FROM t")).toThrow(/mutating/)
    expect(() => assertReadOnlySearchSql("INSERT INTO t VALUES (1)")).toThrow(/mutating/)
    expect(() => assertReadOnlySearchSql("DROP TABLE t")).toThrow(/mutating/)
    expect(() => assertReadOnlySearchSql("SELECT 1; SELECT 2")).toThrow(/multi_statement/)
    expect(() => assertReadOnlySearchSql("")).toThrow(/empty_sql/)
  })
})

describe("connections honest empty state", () => {
  it("reports not configured when env is empty", () => {
    const prev = {
      DB_SEARCH_DATABASE_URL: process.env.DB_SEARCH_DATABASE_URL,
      DATABASE_URL: process.env.DATABASE_URL,
      NEON_DATABASE_URL: process.env.NEON_DATABASE_URL,
      SUPABASE_DB_URL: process.env.SUPABASE_DB_URL,
      DB_SEARCH_SQLITE_PATH: process.env.DB_SEARCH_SQLITE_PATH,
      SQLITE_DATABASE_PATH: process.env.SQLITE_DATABASE_PATH,
    }
    for (const k of Object.keys(prev)) delete process.env[k]
    // Ensure default.db does not exist for this assertion
    const fallback = path.join(process.cwd(), "local-data", "db-search", "sqlite", "default.db")
    const hadFallback = fs.existsSync(fallback)
    if (hadFallback) fs.renameSync(fallback, fallback + ".bak")
    try {
      const pg = resolvePostgres()
      expect(pg.configured).toBe(false)
      if (!pg.configured) expect(pg.reason).toMatch(/No Postgres/)
      const sq = resolveSqlite()
      // May be configured if our test fixture path leaked — unset ensures false unless default.db
      expect(sq.configured).toBe(false)
    } finally {
      if (hadFallback) fs.renameSync(fallback + ".bak", fallback)
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })
})

describe("runSqliteQuery (real node:sqlite)", () => {
  beforeAll(() => {
    writeSqliteFixture(
      FIXTURE,
      `CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT, email TEXT);
       INSERT INTO people (name, email) VALUES ('Ada', 'ada@example.com'), ('Grace', 'grace@example.com');`,
    )
    process.env.DB_SEARCH_SQLITE_PATH = FIXTURE
  })
  afterAll(() => {
    delete process.env.DB_SEARCH_SQLITE_PATH
    if (fs.existsSync(FIXTURE)) fs.unlinkSync(FIXTURE)
  })

  it("runs a real SELECT and returns columns/rows", () => {
    const r = runSqliteQuery({ sql: "SELECT name, email FROM people ORDER BY id" })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.dialect).toBe("sqlite")
    expect(r.columns).toEqual(["name", "email"])
    expect(r.rows).toEqual([
      ["Ada", "ada@example.com"],
      ["Grace", "grace@example.com"],
    ])
    expect(r.rowCount).toBe(2)
  })
  it("blocks DELETE even if pointed at a real DB", () => {
    const r = runSqliteQuery({ sql: "DELETE FROM people" })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toMatch(/mutating/)
  })
  it("returns no_db_configured when path unset", () => {
    const prev = process.env.DB_SEARCH_SQLITE_PATH
    delete process.env.DB_SEARCH_SQLITE_PATH
    delete process.env.SQLITE_DATABASE_PATH
    const fallback = path.join(process.cwd(), "local-data", "db-search", "sqlite", "default.db")
    const had = fs.existsSync(fallback)
    if (had) fs.renameSync(fallback, fallback + ".bak")
    try {
      const r = runSqliteQuery({ sql: "SELECT 1" })
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.error).toBe("no_db_configured")
    } finally {
      if (had) fs.renameSync(fallback + ".bak", fallback)
      if (prev) process.env.DB_SEARCH_SQLITE_PATH = prev
    }
  })
})
