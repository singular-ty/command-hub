/**
 * Line-oriented log ingest. Parses timestamps (Apache error-log brackets, ISO-8601,
 * RFC 3164 syslog) and severity levels. Unparsed timestamps stay null.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export interface LogLine {
  line: number
  timestamp: string | null
  level: string | null
  source: string | null
  message: string
}

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 }

const APACHE = /^\[(?:\w{3}) (\w{3}) (\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})\]\s*(?:\[([a-zA-Z]+)\])?\s*(.*)$/
const ISO = /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s*(?:\[?([A-Za-z]+)\]?)?\s*(.*)$/
const SYSLOG = /^(\w{3})\s+(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\S+) ([^:]+):\s*(.*)$/
const LEVELS = new Set(["emerg", "alert", "crit", "critical", "error", "err", "warn", "warning", "notice", "info", "debug", "trace", "fatal"])

/**
 * Timestamps without a zone are recorded as written (treated as UTC wall-clock, flagged by tzAssumed).
 * syslog lines carry no year; `assumeYear` must be provided or the timestamp stays null.
 */
export function parseLogs(text: string, opts: { assumeYear?: number } = {}): { lines: LogLine[]; tzAssumed: boolean } {
  const out: LogLine[] = []
  let tzAssumed = false
  text.split(/\r?\n/).forEach((raw, idx) => {
    if (!raw.trim()) return
    let m = APACHE.exec(raw)
    if (m) {
      tzAssumed = true
      const d = Date.UTC(Number(m[6]), MONTHS[m[1]] ?? 0, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))
      const lvl = m[7]?.toLowerCase() ?? null
      out.push({ line: idx + 1, timestamp: new Date(d).toISOString(), level: lvl && LEVELS.has(lvl) ? lvl : null, source: null, message: m[8] })
      return
    }
    m = ISO.exec(raw)
    if (m) {
      const hasZone = /Z|[+-]\d{2}:?\d{2}$/.test(m[1])
      if (!hasZone) tzAssumed = true
      const d = new Date(hasZone ? m[1] : `${m[1].replace(" ", "T")}Z`)
      const lvl = m[2]?.toLowerCase() ?? null
      const isLevel = Boolean(lvl && LEVELS.has(lvl))
      out.push({ line: idx + 1, timestamp: Number.isNaN(d.getTime()) ? null : d.toISOString(), level: isLevel ? lvl : null, source: null, message: isLevel ? m[3] : `${m[2] ?? ""} ${m[3]}`.trim() })
      return
    }
    m = SYSLOG.exec(raw)
    if (m) {
      tzAssumed = true
      const ts = opts.assumeYear
        ? new Date(Date.UTC(opts.assumeYear, MONTHS[m[1]] ?? 0, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))).toISOString()
        : null
      out.push({ line: idx + 1, timestamp: ts, level: null, source: `${m[6]}/${m[7]}`, message: m[8] })
      return
    }
    out.push({ line: idx + 1, timestamp: null, level: null, source: null, message: raw })
  })
  return { lines: out, tzAssumed }
}
