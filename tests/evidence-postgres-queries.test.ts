/**
 * N4 — /api/evidence/postgres: no caller SQL; allow-listed, parameterized, READ ONLY queries.
 * The client below records every statement so the test can assert exactly what reaches Postgres.
 * (A real-Postgres run of the same module is recorded in docs/progress/TEST_MATRIX.md.)
 */
import { afterEach, describe, expect, it } from "vitest"
import { parseEvidenceRequest, quoteIdent, runEvidenceQuery, type PgLikeClient } from "@/lib/evidence/postgres-queries"

function recorder(known: { tables: string[]; columns: string[] }) {
  const calls: { text: string; values?: unknown[] }[] = []
  const client: PgLikeClient = {
    async query(text, values) {
      calls.push({ text, values })
      if (text.includes("information_schema.tables") && text.includes("LIMIT 1")) {
        return { rows: known.tables.includes(String(values?.[1])) ? [{ "?column?": 1 }] : [] }
      }
      if (text.includes("information_schema.columns") && text.includes("LIMIT 1")) {
        return { rows: known.columns.includes(String(values?.[2])) ? [{ "?column?": 1 }] : [] }
      }
      return { rows: [{ a: 1 }], fields: [{ name: "a" }] }
    },
  }
  return { client, calls }
}

const ENV = { ...process.env }
afterEach(() => {
  process.env = { ...ENV }
})

describe("parseEvidenceRequest", () => {
  it("refuses raw sql and unknown fields/queries", () => {
    expect(parseEvidenceRequest({ sql: "SELECT pg_terminate_backend(1)" })).toMatchObject({ ok: false, error: "raw_sql_not_accepted" })
    expect(parseEvidenceRequest({ query: "list_tables", extra: 1 })).toMatchObject({ ok: false, error: "unknown_field:extra" })
    expect(parseEvidenceRequest({ query: "drop_everything" })).toMatchObject({ ok: false, error: "unknown_query" })
    expect(parseEvidenceRequest(null)).toMatchObject({ ok: false })
    expect(parseEvidenceRequest({ query: "sample_rows", limit: 10_000 })).toMatchObject({ ok: true, limit: 200 })
  })
})

describe("runEvidenceQuery", () => {
  it("wraps every query in BEGIN READ ONLY + statement_timeout and always rolls back", async () => {
    const { client, calls } = recorder({ tables: [], columns: [] })
    await runEvidenceQuery(client, "list_tables", {}, 10)
    expect(calls[0].text).toBe("BEGIN READ ONLY")
    expect(calls[1].text).toMatch(/^SET LOCAL statement_timeout = \d+$/)
    expect(calls.at(-1)?.text).toBe("ROLLBACK")
    expect(calls[2].values).toEqual([["pg_catalog", "information_schema", "pg_toast"], 10])
  })
  it("rejects identifier injection before any table SQL is built", async () => {
    const { client, calls } = recorder({ tables: ["users"], columns: ["email"] })
    for (const table of ['users"; DROP TABLE x;--', "users;", "pg_sleep(10)", "a b"]) {
      const r = await runEvidenceQuery(client, "sample_rows", { table }, 5)
      expect(r).toMatchObject({ ok: false, error: "bad_table" })
    }
    expect(calls.some((c) => /DROP|pg_sleep/i.test(c.text))).toBe(false)
  })
  it("unknown tables / columns are refused via information_schema lookup", async () => {
    const { client } = recorder({ tables: ["users"], columns: ["email"] })
    expect(await runEvidenceQuery(client, "count_rows", { table: "secrets" }, 5)).toMatchObject({ ok: false, error: "table_not_found" })
    expect(await runEvidenceQuery(client, "find_rows", { table: "users", column: "password", value: "x" }, 5)).toMatchObject({ ok: false, error: "column_not_found" })
  })
  it("find_rows binds the value as a parameter and escapes LIKE metacharacters", async () => {
    const { client, calls } = recorder({ tables: ["users"], columns: ["email"] })
    const r = await runEvidenceQuery(client, "find_rows", { table: "users", column: "email", value: "'; SELECT pg_terminate_backend(1);--%_" }, 5)
    expect(r.ok).toBe(true)
    const q = calls.find((c) => c.text.includes("ILIKE"))!
    expect(q.text).toBe('SELECT * FROM "public"."users" WHERE "email"::text ILIKE $1 LIMIT $2')
    expect(q.values).toEqual(["%'; SELECT pg\\_terminate\\_backend(1);--\\%\\_%", 5])
  })
  it("quoteIdent refuses anything outside the identifier grammar", () => {
    expect(quoteIdent("users")).toBe('"users"')
    expect(() => quoteIdent('x"y')).toThrow()
  })
})

describe("POST /api/evidence/postgres", () => {
  it("requires the hub token and refuses raw SQL with a token", async () => {
    process.env.POSTGRES_URL = "postgres://u:p@127.0.0.1:1/db"
    process.env.HUB_API_TOKEN = "evidence-test-token-0123456789abcdef"
    const { POST } = await import("@/app/api/evidence/postgres/route")
    const { NextRequest } = await import("next/server")
    const mk = (body: unknown, tok?: string) =>
      new NextRequest("http://127.0.0.1/api/evidence/postgres", { method: "POST", headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: JSON.stringify(body) })
    expect((await POST(mk({ query: "list_tables" }))).status).toBe(401)
    const r = await POST(mk({ sql: "SELECT pg_sleep(30)" }, process.env.HUB_API_TOKEN))
    expect(r.status).toBe(400)
    expect((await r.json()).error).toBe("raw_sql_not_accepted")
  })
})
