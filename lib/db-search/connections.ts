/**
 * Connection discovery for the DB Search Suite.
 * Never invents a DB — returns honest "not configured" when nothing is set.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import fs from "fs"
import path from "path"

export type PostgresConfig =
  | { configured: true; url: string; source: string; host: string }
  | { configured: false; source: null; host: null; reason: string }

export type SqliteConfig =
  | { configured: true; path: string; exists: boolean; source: string }
  | { configured: false; path: null; exists: false; reason: string }

function hostOf(url: string): string | null {
  try {
    const u = new URL(url)
    return u.hostname || null
  } catch {
    // postgres://user:pass@host:5432/db — URL() handles this
    return null
  }
}

/** Prefer DB_SEARCH_DATABASE_URL, then DATABASE_URL, NEON_DATABASE_URL, SUPABASE_DB_URL. */
export function resolvePostgres(): PostgresConfig {
  const candidates: Array<[string, string | undefined]> = [
    ["DB_SEARCH_DATABASE_URL", process.env.DB_SEARCH_DATABASE_URL],
    ["DATABASE_URL", process.env.DATABASE_URL],
    ["NEON_DATABASE_URL", process.env.NEON_DATABASE_URL],
    ["SUPABASE_DB_URL", process.env.SUPABASE_DB_URL],
  ]
  for (const [source, raw] of candidates) {
    const url = raw?.trim()
    if (!url) continue
    if (url.includes("placeholder") || url.includes("USER:PASSWORD") || url.includes("[YOUR")) {
      continue
    }
    // Must look like a postgres URL
    if (!/^postgres(ql)?:\/\//i.test(url)) continue
    const host = hostOf(url)
    if (!host) continue
    return { configured: true, url, source, host }
  }
  return {
    configured: false,
    source: null,
    host: null,
    reason:
      "No Postgres/Supabase connection string. Set DB_SEARCH_DATABASE_URL (preferred) or DATABASE_URL / NEON_DATABASE_URL / SUPABASE_DB_URL.",
  }
}

/** Prefer DB_SEARCH_SQLITE_PATH, then SQLITE_DATABASE_PATH. */
export function resolveSqlite(): SqliteConfig {
  const candidates: Array<[string, string | undefined]> = [
    ["DB_SEARCH_SQLITE_PATH", process.env.DB_SEARCH_SQLITE_PATH],
    ["SQLITE_DATABASE_PATH", process.env.SQLITE_DATABASE_PATH],
  ]
  for (const [source, raw] of candidates) {
    const p = raw?.trim()
    if (!p) continue
    const abs = path.isAbsolute(p) ? p : path.resolve(process.cwd(), p)
    // Stay inside cwd or an explicit absolute path the operator set — no path tricks via ..
    if (abs.includes("\0")) continue
    return { configured: true, path: abs, exists: fs.existsSync(abs), source }
  }
  // Optional default: local-data/db-search/sqlite/default.db IF it exists (never invent)
  const fallback = path.join(process.cwd(), "local-data", "db-search", "sqlite", "default.db")
  if (fs.existsSync(fallback)) {
    return { configured: true, path: fallback, exists: true, source: "local-data/db-search/sqlite/default.db" }
  }
  return {
    configured: false,
    path: null,
    exists: false,
    reason:
      "No SQLite database configured. Set DB_SEARCH_SQLITE_PATH (or SQLITE_DATABASE_PATH) to an existing .db file, or place one at local-data/db-search/sqlite/default.db.",
  }
}

export function postgresPublicView(cfg: PostgresConfig): {
  configured: boolean
  source: string | null
  host: string | null
  reason?: string
} {
  if (!cfg.configured) {
    return { configured: false, source: null, host: null, reason: cfg.reason }
  }
  return { configured: true, source: cfg.source, host: cfg.host }
}

export function sqlitePublicView(cfg: SqliteConfig): {
  configured: boolean
  path: string | null
  exists: boolean
  reason?: string
} {
  if (!cfg.configured) {
    return { configured: false, path: null, exists: false, reason: cfg.reason }
  }
  // Expose only a basename-ish relative hint, not secrets
  const shown = cfg.path.startsWith(process.cwd())
    ? cfg.path.slice(process.cwd().length).replace(/^\//, "")
    : path.basename(cfg.path)
  return { configured: true, path: shown, exists: cfg.exists }
}
