import { NextRequest, NextResponse } from "next/server"
import { EVIDENCE_QUERY_IDS, parseEvidenceRequest, runEvidenceQuery } from "@/lib/evidence/postgres-queries"
import { requireHubAuth } from "@/lib/security/api-auth"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

function isLocalDsn(dsn: string): boolean {
  try {
    const h = new URL(dsn).hostname
    return h === "" || h === "localhost" || h === "127.0.0.1" || h === "::1" || h.startsWith("/")
  } catch {
    return false
  }
}

function getDsn(): string | null {
  return (
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.NEON_DATABASE_URL ||
    null
  )
}

export async function GET(req: Request) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "evidence/postgres:GET" })
  if (authDenied) return authDenied
  const present = !!getDsn()
  return NextResponse.json({
    ok: true,
    dsn_present: present,
    note: "Allow-listed, parameterized, READ ONLY queries only. POST {query, params, limit}. Raw SQL is refused.",
    queries: EVIDENCE_QUERY_IDS,
  })
}

export async function POST(req: NextRequest) {
  // Route-auth sweep 2026-11-27 (Heimdall deep map: 65 fully open routes). Fail closed.
  const authDenied = requireHubAuth(req, { surface: "evidence/postgres:POST", requireInSecureMode: true })
  if (authDenied) return authDenied
  const dsn = getDsn()
  if (!dsn) {
    return NextResponse.json({ ok: false, error: "postgres_dsn_missing" }, { status: 503 })
  }
  try {
    const parsed = parseEvidenceRequest(await req.json().catch(() => null))
    if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error, queries: EVIDENCE_QUERY_IDS }, { status: parsed.status })

    let Client: typeof import("pg").Client
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Client = require("pg").Client
    } catch {
      return NextResponse.json({ ok: false, error: "pg_module_missing" }, { status: 503 })
    }
    const client = new Client({
      connectionString: dsn.replace(/([?&])sslmode=[^&]*/g, "$1").replace(/[?&]$/, ""),
      connectionTimeoutMillis: 12000,
      ...(isLocalDsn(dsn) ? {} : { ssl: { rejectUnauthorized: process.env.EVIDENCE_PG_TLS_INSECURE !== "1" } }),
    })
    try {
      await client.connect()
      const r = await runEvidenceQuery(client, parsed.query, parsed.params, parsed.limit)
      if (!r.ok) return NextResponse.json(r, { status: r.status })
      return NextResponse.json(r)
    } finally {
      try { await client.end() } catch {}
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "error"
    // sanitize potential credential leakage
    const safe = msg.replace(/[A-Za-z0-9+/=_\-.]{20,}/g, "<redacted>").replace(/@[^\s/]+/g, "@<host>").slice(0, 180)
    return NextResponse.json({ ok: false, error: "query_failed", detail: safe }, { status: 400 })
  }
}
