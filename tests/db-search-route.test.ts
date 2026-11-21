/**
 * Route auth + behavior tests for /api/db-search/*.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from "vitest"
import { NextRequest } from "next/server"
import fs from "fs"
import path from "path"
import * as statusRoute from "@/app/api/db-search/status/route"
import * as jsonRoute from "@/app/api/db-search/json/route"
import * as sqlRoute from "@/app/api/db-search/sql/route"
import * as queryRoute from "@/app/api/db-search/query/route"
import { writeSqliteFixture } from "@/lib/db-search/sql"
import { listJsonDocs, deleteJsonDoc } from "@/lib/db-search/store"

const TOKEN = "db-search-test-token-9f3a"
const FIXTURE = path.join(process.cwd(), "local-data", "db-search", "sqlite", "route-fixture.db")

function req(url: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (init.token !== null) headers.Authorization = `Bearer ${init.token ?? TOKEN}`
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method: init.method || "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
}

const savedEnv: Record<string, string | undefined> = {}

beforeEach(() => {
  for (const k of [
    "HUB_API_TOKEN",
    "OPERATOR_API_TOKEN",
    "HEIMDALL_API_KEY",
    "HUB_OPEN_LAB",
    "SECURE_MODE",
    "DB_SEARCH_DATABASE_URL",
    "DATABASE_URL",
    "DB_SEARCH_SQLITE_PATH",
    "SQLITE_DATABASE_PATH",
  ]) {
    savedEnv[k] = process.env[k]
  }
  process.env.HUB_API_TOKEN = TOKEN
  delete process.env.HUB_OPEN_LAB
  delete process.env.SECURE_MODE
  delete process.env.DB_SEARCH_DATABASE_URL
  delete process.env.DATABASE_URL
  delete process.env.NEON_DATABASE_URL
  delete process.env.SUPABASE_DB_URL
  // clean any leftover docs from prior runs with our test prefix
  for (const d of listJsonDocs()) {
    if (d.name.startsWith("route-test")) deleteJsonDoc(d.id)
  }
})

afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

beforeAll(() => {
  writeSqliteFixture(
    FIXTURE,
    `CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT); INSERT INTO t (v) VALUES ('alpha'), ('beta');`,
  )
})
afterAll(() => {
  if (fs.existsSync(FIXTURE)) fs.unlinkSync(FIXTURE)
})

describe("db-search auth (fail closed)", () => {
  it("status/json/sql/query reject missing or wrong token", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    for (const [name, call] of [
      ["status", () => statusRoute.GET(req("/api/db-search/status", { token: null }))],
      ["json", () => jsonRoute.GET(req("/api/db-search/json", { token: null }))],
      ["sql", () => sqlRoute.GET(req("/api/db-search/sql", { token: null }))],
      ["query", () => queryRoute.GET(req("/api/db-search/query", { token: null }))],
    ] as const) {
      const res = await call()
      expect(res.status, name).toBe(401)
    }
    const bad = await statusRoute.GET(req("/api/db-search/status", { token: "wrong" }))
    expect(bad.status).toBe(401)
  })
  it("rejects even in open lab when requireInSecureMode", async () => {
    delete process.env.HUB_API_TOKEN
    process.env.HUB_OPEN_LAB = "1"
    const res = await statusRoute.GET(req("/api/db-search/status", { token: null }))
    expect(res.status).toBe(403)
  })
})

describe("db-search JSON upload + query", () => {
  it("uploads, queries via shared API, deletes", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    const up = await jsonRoute.POST(
      req("/api/db-search/json", {
        method: "POST",
        body: { action: "upload", name: "route-test.json", json: { users: [{ email: "x@y.z" }] } },
      }),
    )
    expect(up.status).toBe(200)
    const upBody = await up.json()
    expect(upBody.ok).toBe(true)
    const id = upBody.meta.id as string

    const q = await queryRoute.POST(
      req("/api/db-search/query", {
        method: "POST",
        body: { kind: "json", docId: id, expression: "$.users[*].email" },
      }),
    )
    expect(q.status).toBe(200)
    const qBody = await q.json()
    expect(qBody.matchCount).toBe(1)
    expect(qBody.matches[0].value).toBe("x@y.z")

    const del = await jsonRoute.POST(
      req("/api/db-search/json", { method: "POST", body: { action: "delete", id } }),
    )
    expect(del.status).toBe(200)
  })
})

describe("db-search SQL honest + real", () => {
  it("returns no_db_configured when nothing is set", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    delete process.env.DB_SEARCH_SQLITE_PATH
    const fallback = path.join(process.cwd(), "local-data", "db-search", "sqlite", "default.db")
    const had = fs.existsSync(fallback)
    if (had) fs.renameSync(fallback, fallback + ".bak")
    try {
      const res = await queryRoute.POST(
        req("/api/db-search/query", { method: "POST", body: { kind: "sql", sql: "SELECT 1" } }),
      )
      expect(res.status).toBe(503)
      expect(await res.json()).toMatchObject({ error: "no_db_configured" })
    } finally {
      if (had) fs.renameSync(fallback + ".bak", fallback)
    }
  })
  it("runs a real sqlite SELECT when configured", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.DB_SEARCH_SQLITE_PATH = FIXTURE
    const res = await sqlRoute.POST(
      req("/api/db-search/sql", { method: "POST", body: { dialect: "sqlite", sql: "SELECT v FROM t ORDER BY id" } }),
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.dialect).toBe("sqlite")
    expect(body.rows).toEqual([["alpha"], ["beta"]])
  })
  it("blocks mutating SQL", async () => {
    process.env.HUB_API_TOKEN = TOKEN
    process.env.DB_SEARCH_SQLITE_PATH = FIXTURE
    const res = await queryRoute.POST(
      req("/api/db-search/query", { method: "POST", body: { kind: "sql", sql: "DELETE FROM t" } }),
    )
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: "mutating_sql_blocked" })
  })
})
