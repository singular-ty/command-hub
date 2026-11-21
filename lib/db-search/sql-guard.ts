/**
 * Read-only SQL guard for the DB Search Suite.
 * Reuses the same rules as the evidence sqlite explorer, plus SHOW/VALUES.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

import { assertReadOnlySql } from "@/lib/evidence/paths"

const EXTRA_ALLOWED = new Set(["SHOW", "VALUES"])

/**
 * Throws on empty, multi-statement, or mutating SQL.
 * Allows SELECT / WITH / EXPLAIN / PRAGMA (safe subset) / SHOW / VALUES.
 */
export function assertReadOnlySearchSql(sql: string): string {
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .trim()
  if (!stripped) throw new Error("empty_sql")
  if (stripped.length > 20_000) throw new Error("sql_too_long")

  const first = stripped.replace(/^\(+/, "").trim().split(/\s+/)[0]?.toUpperCase() || ""
  if (EXTRA_ALLOWED.has(first)) {
    // Block stacked statements for SHOW/VALUES the same way.
    const withoutStrings = stripped.replace(/'(?:[^']|'')*'/g, "''")
    if (withoutStrings.includes(";")) {
      const parts = withoutStrings.split(";").map((s) => s.trim()).filter(Boolean)
      if (parts.length > 1) throw new Error("multi_statement_blocked")
    }
    const upper = stripped.toUpperCase()
    for (const bad of ["INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "CREATE", "ATTACH", "DETACH", "TRUNCATE", "GRANT", "REVOKE", "COPY"]) {
      if (new RegExp(`\\b${bad}\\b`).test(upper)) throw new Error("mutating_sql_blocked")
    }
    return stripped
  }

  assertReadOnlySql(stripped)
  return stripped
}
