/**
 * Five-field UTC cron. No names, no macros.
 * When both day-of-month and day-of-week are restricted, a day matches if either matches.
 * Day-of-week 7 is Sunday, the same as 0.
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC. Implemented with Grok Bot.
 */

export interface CronField {
  star: boolean
  values: Set<number>
}

export interface CronExpr {
  minute: CronField
  hour: CronField
  dom: CronField
  month: CronField
  dow: CronField
}

export type ParseCronResult = { ok: true; expr: CronExpr } | { ok: false; error: string }

const MINUTE_MS = 60_000
const HORIZON_MS = 8 * 366 * 24 * 60 * MINUTE_MS

function expandToken(token: string, min: number, max: number, dow: boolean): number[] | null {
  let body = token
  let step = 1
  const slash = token.indexOf("/")
  if (slash !== -1) {
    body = token.slice(0, slash)
    const stepText = token.slice(slash + 1)
    if (!/^\d+$/.test(stepText)) return null
    step = Number(stepText)
    if (step < 1) return null
  }
  let start: number
  let end: number
  if (body === "*") {
    start = min
    end = max
  } else if (/^\d+$/.test(body)) {
    start = Number(body)
    end = slash === -1 ? start : max
  } else {
    const range = body.match(/^(\d+)-(\d+)$/)
    if (!range) return null
    start = Number(range[1])
    end = Number(range[2])
  }
  const limit = dow ? 7 : max
  if (start < min || end > limit || start > end) return null
  const out: number[] = []
  for (let v = start; v <= end; v += step) {
    const n = dow && v === 7 ? 0 : v
    if (n < min || n > max) return null
    out.push(n)
  }
  return out.length > 0 ? out : null
}

function parseField(spec: string, min: number, max: number, dow = false): CronField | null {
  const parts = spec.split(",")
  if (parts.some((p) => p.length === 0)) return null
  if (parts.includes("*") && parts.length > 1) return null
  if (parts.length === 1 && parts[0] === "*") {
    const values = new Set<number>()
    for (let v = min; v <= max; v++) values.add(v)
    return { star: true, values }
  }
  const values = new Set<number>()
  for (const part of parts) {
    const expanded = expandToken(part, min, max, dow)
    if (!expanded) return null
    for (const n of expanded) values.add(n)
  }
  return values.size > 0 ? { star: false, values } : null
}

export function parseCron(input: string): ParseCronResult {
  if (typeof input !== "string") return { ok: false, error: "cron_invalid" }
  const fields = input.trim().split(/\s+/)
  if (fields.length !== 5) return { ok: false, error: "cron_invalid" }
  const minute = parseField(fields[0], 0, 59)
  const hour = parseField(fields[1], 0, 23)
  const dom = parseField(fields[2], 1, 31)
  const month = parseField(fields[3], 1, 12)
  const dow = parseField(fields[4], 0, 6, true)
  if (!minute || !hour || !dom || !month || !dow) return { ok: false, error: "cron_invalid" }
  return { ok: true, expr: { minute, hour, dom, month, dow } }
}

function dayMatches(expr: CronExpr, year: number, monthIndex: number, date: number): boolean {
  const dow = new Date(Date.UTC(year, monthIndex, date)).getUTCDay()
  const domOk = expr.dom.values.has(date)
  const dowOk = expr.dow.values.has(dow)
  if (expr.dom.star && expr.dow.star) return true
  if (expr.dom.star) return dowOk
  if (expr.dow.star) return domOk
  return domOk || dowOk
}

/** Smallest matching UTC minute strictly after `afterMs`, or null when none exists within eight years. */
export function nextCron(input: string, afterMs: number): number | null {
  const parsed = parseCron(input)
  if (!parsed.ok || !Number.isFinite(afterMs)) return null
  const expr = parsed.expr
  let t = Math.floor(afterMs / MINUTE_MS) * MINUTE_MS + MINUTE_MS
  const end = t + HORIZON_MS
  while (t <= end) {
    const prev = t
    const d = new Date(t)
    const year = d.getUTCFullYear()
    const monthIndex = d.getUTCMonth()
    const month = monthIndex + 1
    const date = d.getUTCDate()
    const hour = d.getUTCHours()
    const minute = d.getUTCMinutes()
    if (!expr.month.values.has(month)) {
      t = Date.UTC(year, monthIndex + 1, 1, 0, 0, 0)
    } else if (!dayMatches(expr, year, monthIndex, date)) {
      t = Date.UTC(year, monthIndex, date + 1, 0, 0, 0)
    } else if (!expr.hour.values.has(hour)) {
      t = Date.UTC(year, monthIndex, date, hour + 1, 0, 0)
    } else if (!expr.minute.values.has(minute)) {
      let found: number | null = null
      for (let m = minute + 1; m <= 59; m++) {
        if (expr.minute.values.has(m)) {
          found = m
          break
        }
      }
      if (found == null) t = Date.UTC(year, monthIndex, date, hour + 1, 0, 0)
      else return Date.UTC(year, monthIndex, date, hour, found, 0)
    } else {
      return t
    }
    if (!(t > prev)) return null
  }
  return null
}
