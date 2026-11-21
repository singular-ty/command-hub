/**
 * Aggregate status for the DB Search Suite — real counts, honest "not configured".
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import {
  DB_SEARCH_CREDIT,
  DEFAULT_MAX_BYTES_PER_DOC,
  DEFAULT_MAX_DOCS,
  DEFAULT_MAX_JSON_MATCHES,
  DEFAULT_MAX_ROWS,
  DEFAULT_STATEMENT_TIMEOUT_MS,
  type DbSearchStatus,
} from "./types"
import { listJsonDocs, jsonStoreDir } from "./store"
import { resolvePostgres, resolveSqlite, postgresPublicView, sqlitePublicView } from "./connections"

export function getDbSearchStatus(): DbSearchStatus {
  const pg = resolvePostgres()
  const sq = resolveSqlite()
  return {
    ok: true,
    module: "db-search",
    json: {
      configured: true,
      docCount: listJsonDocs().length,
      storeDir: "local-data/db-search/json",
      maxDocs: Number(process.env.DB_SEARCH_MAX_DOCS || DEFAULT_MAX_DOCS),
      maxBytesPerDoc: Number(process.env.DB_SEARCH_MAX_BYTES || DEFAULT_MAX_BYTES_PER_DOC),
    },
    sql: {
      postgres: postgresPublicView(pg),
      sqlite: sqlitePublicView(sq),
    },
    limits: {
      maxRows: Number(process.env.DB_SEARCH_MAX_ROWS || DEFAULT_MAX_ROWS),
      maxJsonMatches: Number(process.env.DB_SEARCH_MAX_JSON_MATCHES || DEFAULT_MAX_JSON_MATCHES),
      statementTimeoutMs: Number(process.env.DB_SEARCH_STATEMENT_TIMEOUT_MS || DEFAULT_STATEMENT_TIMEOUT_MS),
    },
    credit: DB_SEARCH_CREDIT,
  }
}

export function storeDirAbs(): string {
  return jsonStoreDir()
}
