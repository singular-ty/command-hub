/**
 * Caller memory — persistence across calls and texts.
 * Per caller (E.164): turns (who/text/at/channel), a running prosody baseline, the operator flag,
 * and a remember-consent flag. Callers other than the operator are remembered ONLY after they say
 * yes to "may I remember this conversation?" (asked once per new caller) — otherwise only the
 * current call's turns are kept and they are dropped at hang-up.
 * The operator's own calls also feed Harmonic spiral memory (remember:true in brain.ts).
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import { emptyBaseline, type ProsodyBaseline, type ProsodyState } from "./prosody"
import { envOf, nowOf, readJson, writeJson, type SuiteHooks } from "./store"

export interface Turn {
  who: "caller" | "ai"
  text: string
  at: string
  channel: "voice" | "sms"
  prosody?: ProsodyState
}

export interface CallerRecord {
  number: string
  isOperator: boolean
  remember: "yes" | "no" | "unasked"
  turns: Turn[]
  baseline: ProsodyBaseline
  firstSeen: string
  lastSeen: string
  calls: number
}

type Book = Record<string, CallerRecord>
const FILE = "callers.json"
const MAX_TURNS = 400

export function operatorNumbers(h?: SuiteHooks): string[] {
  return (envOf(h).PHONE_OPERATOR_NUMBERS || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => /^\+[1-9]\d{7,14}$/.test(s))
}

export function loadCaller(number: string, h?: SuiteHooks): CallerRecord {
  const book = readJson<Book>(FILE, {}, h)
  const at = new Date(nowOf(h)).toISOString()
  const isOperator = operatorNumbers(h).includes(number)
  return (
    book[number] ?? {
      number,
      isOperator,
      remember: isOperator ? "yes" : "unasked",
      turns: [],
      baseline: emptyBaseline(),
      firstSeen: at,
      lastSeen: at,
      calls: 0,
    }
  )
}

export function saveCaller(rec: CallerRecord, h?: SuiteHooks): void {
  const book = readJson<Book>(FILE, {}, h)
  rec.isOperator = operatorNumbers(h).includes(rec.number)
  if (rec.isOperator) rec.remember = "yes"
  rec.turns = rec.turns.slice(-MAX_TURNS)
  rec.lastSeen = new Date(nowOf(h)).toISOString()
  book[rec.number] = rec
  writeJson(FILE, book, h)
}

/** End of a call: callers who did not consent keep only the counters, not the words. */
export function endCall(number: string, h?: SuiteHooks): void {
  const rec = loadCaller(number, h)
  rec.calls += 1
  if (rec.remember !== "yes") rec.turns = []
  saveCaller(rec, h)
}

export function forgetCaller(number: string, h?: SuiteHooks): boolean {
  const book = readJson<Book>(FILE, {}, h)
  if (!book[number]) return false
  delete book[number]
  writeJson(FILE, book, h)
  return true
}

export function listCallers(h?: SuiteHooks): Array<Omit<CallerRecord, "turns" | "baseline"> & { turnCount: number; baselineN: number }> {
  const book = readJson<Book>(FILE, {}, h)
  return Object.values(book).map(({ turns, baseline, ...r }) => ({ ...r, turnCount: turns.length, baselineN: baseline.n }))
}

const YES = /\b(yes|yeah|yep|sure|ok(ay)?|go ahead|that'?s fine|you can|please do)\b/i
const NO = /\b(no|nope|don'?t|do not|rather not|no thanks)\b/i
/** Interpret a reply to the remember question. Null when the reply is neither yes nor no. */
export function parseRememberReply(text: string): "yes" | "no" | null {
  if (NO.test(text)) return "no"
  if (YES.test(text)) return "yes"
  return null
}

/** A compact memory summary for the brain prompt (recent turns, newest last). */
export function memoryContext(rec: CallerRecord, maxTurns = 16): string {
  const recent = rec.turns.slice(-maxTurns)
  if (!recent.length) return "No earlier conversation with this caller is stored."
  return recent.map((t) => `${t.at.slice(0, 16)} ${t.channel} ${t.who === "ai" ? "you" : "caller"}: ${t.text.slice(0, 280)}`).join("\n")
}
