/**
 * SignalFrame timestamp helpers.
 *
 * Canonical representation for persistence and network: ISO-8601 string
 * (UTC, `Date#toISOString()`). Components must never call `.toLocale*()` /
 * `.toTimeString()` on a persisted or deserialized value directly — values
 * coming back from localStorage, the team bus, or an export are strings (or
 * legacy epoch numbers), not Date instances. Use `formatTimestamp` instead.
 *
 * Regression guard for: "message.timestamp.toLocaleTimeString is not a function".
 */

export type IsoTimestamp = string

/** Placeholder rendered when a timestamp is missing or malformed. */
export const TIMESTAMP_FALLBACK = "--:--:--"

/**
 * Parse an unknown value into a valid Date, or null.
 * Accepts: Date instance, ISO/RFC string, epoch milliseconds (number or numeric string).
 * Never throws.
 */
export function parseTimestamp(value: unknown): Date | null {
  if (value == null) return null
  let d: Date
  if (value instanceof Date) {
    d = new Date(value.getTime())
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) return null
    d = new Date(value)
  } else if (typeof value === "string") {
    const s = value.trim()
    if (!s) return null
    d = /^-?\d+$/.test(s) ? new Date(Number(s)) : new Date(s)
  } else {
    return null
  }
  return Number.isNaN(d.getTime()) ? null : d
}

/** Canonical ISO string for a value, or null when it cannot be parsed. */
export function toIsoTimestamp(value: unknown): IsoTimestamp | null {
  const d = parseTimestamp(value)
  return d ? d.toISOString() : null
}

/** Current time as canonical ISO string. */
export function nowIso(): IsoTimestamp {
  return new Date().toISOString()
}

export type TimestampFormat = "time" | "datetime"

/**
 * Display-safe formatter. Returns `fallback` for missing/malformed input
 * instead of throwing or rendering "Invalid Date".
 */
export function formatTimestamp(
  value: unknown,
  opts: { format?: TimestampFormat; fallback?: string; locale?: string } = {},
): string {
  const d = parseTimestamp(value)
  const fallback = opts.fallback ?? TIMESTAMP_FALLBACK
  if (!d) return fallback
  try {
    return opts.format === "datetime" ? d.toLocaleString(opts.locale) : d.toLocaleTimeString(opts.locale)
  } catch {
    return fallback
  }
}
