/**
 * Browser / collab client for the shared DB Search query API.
 * Used by the page, terminals, WhisperMesh helpers, and SignalFrame collab windows.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import type { SharedQueryRequest } from "./types"

export type DbSearchClientOpts = {
  /** Absolute origin (e.g. "" for same-origin, or http://127.0.0.1:3140). */
  baseUrl?: string
  /** Hub API token — sent as Authorization: Bearer. */
  token: string
  fetchImpl?: typeof fetch
}

function headers(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "content-type": "application/json",
  }
}

export async function dbSearchStatus(opts: DbSearchClientOpts): Promise<Response> {
  const fetchImpl = opts.fetchImpl || fetch
  const base = (opts.baseUrl || "").replace(/\/$/, "")
  return fetchImpl(`${base}/api/db-search/status`, {
    headers: headers(opts.token),
    cache: "no-store",
  })
}

export async function dbSearchQuery(
  opts: DbSearchClientOpts,
  body: SharedQueryRequest,
): Promise<Response> {
  const fetchImpl = opts.fetchImpl || fetch
  const base = (opts.baseUrl || "").replace(/\/$/, "")
  return fetchImpl(`${base}/api/db-search/query`, {
    method: "POST",
    headers: headers(opts.token),
    body: JSON.stringify(body),
  })
}

/** Format a compact one-liner help for terminals / collab panes. */
export function dbSearchCliHelp(): string {
  return [
    "db-search — shared query API (hub-token gated)",
    "  GET  /api/db-search/status",
    "  POST /api/db-search/json     { action: list|upload|delete|query, ... }",
    "  POST /api/db-search/sql      { dialect?: auto|postgres|sqlite, sql, params?, limit? }",
    "  POST /api/db-search/query    { kind: json|sql, ... }  ← terminals / WhisperMesh / SignalFrame",
    "JSON query: { kind:'json', docId, expression:'$.users[*].email', publish?:true }",
    "SQL query:  { kind:'sql', sql:'SELECT 1', dialect:'auto', params:[], publish?:true }",
    "Env: DB_SEARCH_DATABASE_URL | DATABASE_URL | DB_SEARCH_SQLITE_PATH",
    "UI:  /intelligence/db-search",
  ].join("\n")
}
