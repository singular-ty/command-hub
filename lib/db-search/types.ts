/**
 * Shared types for the DB Search Suite (JSONPath + read-only SQL).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export type SqlDialect = "postgres" | "sqlite"

export type DbSearchStatus = {
  ok: true
  module: "db-search"
  json: {
    configured: true
    docCount: number
    storeDir: string
    maxDocs: number
    maxBytesPerDoc: number
  }
  sql: {
    postgres: {
      configured: boolean
      source: string | null
      /** Host only — never the full URL or credentials. */
      host: string | null
      reason?: string
    }
    sqlite: {
      configured: boolean
      path: string | null
      exists: boolean
      reason?: string
    }
  }
  limits: {
    maxRows: number
    maxJsonMatches: number
    statementTimeoutMs: number
  }
  credit: string
}

export type JsonDocMeta = {
  id: string
  name: string
  bytes: number
  uploadedAt: string
  /** sha256 of raw bytes */
  sha256: string
}

export type JsonQueryResult = {
  ok: true
  docId: string
  expression: string
  matchCount: number
  truncated: boolean
  matches: Array<{ path: string; value: unknown }>
}

export type SqlQueryResult = {
  ok: true
  dialect: SqlDialect
  columns: string[]
  rows: unknown[][]
  rowCount: number
  truncated: boolean
  durationMs: number
}

export type SharedQueryRequest =
  | {
      kind: "json"
      docId: string
      expression: string
      limit?: number
      /** When true, post a short summary onto WhisperMesh (team channel). */
      publish?: boolean
      from?: string
    }
  | {
      kind: "sql"
      dialect?: SqlDialect | "auto"
      sql: string
      params?: unknown[]
      limit?: number
      publish?: boolean
      from?: string
    }

export const DB_SEARCH_CREDIT =
  "Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC."

export const DEFAULT_MAX_ROWS = 500
export const DEFAULT_MAX_JSON_MATCHES = 500
export const DEFAULT_STATEMENT_TIMEOUT_MS = 8_000
export const DEFAULT_MAX_DOCS = 64
export const DEFAULT_MAX_BYTES_PER_DOC = 8 * 1024 * 1024
