/**
 * Companion Assistant — consent + per-user local profile store.
 *
 * Learn Mode is OFF by default. Nothing about a user's messages or activity is
 * written unless that user explicitly opted in (learn=true). Voice transcripts
 * additionally need voice=true. Everything lives on this box under
 * <data>/companion-assistant/users/<sha256(userId)[0:16]>/ and `forgetUser`
 * deletes that whole directory.
 *
 * Files per user:
 *   consent.json   { learn, voice, updatedAt, history[] }
 *   activity.jsonl one event per line { at, channel, intent, key, text? }
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

type Env = Record<string, string | undefined>

export type Channel = "chat" | "console" | "voice"

export interface Consent {
  learn: boolean
  voice: boolean
  /** keep message text in the activity log (otherwise only timing + intent key) */
  storeText: boolean
  updatedAt: number | null
  history: Array<{ at: number; learn: boolean; voice: boolean; storeText: boolean }>
}

export interface ActivityEvent {
  at: number
  channel: Channel
  intent: string
  /** normalized request key used by the sequence model */
  key: string
  text?: string
}

export const DEFAULT_CONSENT: Consent = Object.freeze({
  learn: false,
  voice: false,
  storeText: false,
  updatedAt: null,
  history: [],
}) as Consent

export function companionDataDir(env: Env = process.env): string {
  const e = env.COMPANION_ASSISTANT_DATA_DIR?.trim()
  if (e) return e
  return path.join(process.cwd(), "local-data", "companion-assistant")
}

export function normalizeUserId(userId: string | null | undefined): string {
  const u = String(userId ?? "").normalize("NFKC").trim().toLowerCase()
  return u || "operator"
}

export function userKey(userId: string | null | undefined): string {
  return crypto.createHash("sha256").update(normalizeUserId(userId)).digest("hex").slice(0, 16)
}

export function userDir(userId: string | null | undefined, env: Env = process.env): string {
  return path.join(companionDataDir(env), "users", userKey(userId))
}

function consentPath(userId: string, env: Env): string {
  return path.join(userDir(userId, env), "consent.json")
}

function activityPath(userId: string, env: Env): string {
  return path.join(userDir(userId, env), "activity.jsonl")
}

export function readConsent(userId: string, env: Env = process.env): Consent {
  const p = consentPath(userId, env)
  if (!fs.existsSync(p)) return { ...DEFAULT_CONSENT, history: [] }
  try {
    const c = JSON.parse(fs.readFileSync(p, "utf8")) as Partial<Consent>
    return {
      learn: c.learn === true,
      voice: c.voice === true && c.learn === true,
      storeText: c.storeText === true && c.learn === true,
      updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : null,
      history: Array.isArray(c.history) ? c.history : [],
    }
  } catch {
    // unreadable consent file → treat as no consent (fail closed)
    return { ...DEFAULT_CONSENT, history: [] }
  }
}

/**
 * Set consent. Only literal `true` opts in. voice/storeText require learn.
 * Turning learn off stops capture immediately; existing data stays until forgetUser.
 */
export function setConsent(
  userId: string,
  input: { learn?: unknown; voice?: unknown; storeText?: unknown },
  env: Env = process.env,
  now: number = Date.now(),
): Consent {
  const prev = readConsent(userId, env)
  const learn = input.learn === undefined ? prev.learn : input.learn === true
  const voice = learn && (input.voice === undefined ? prev.voice : input.voice === true)
  const storeText = learn && (input.storeText === undefined ? prev.storeText : input.storeText === true)
  const next: Consent = {
    learn,
    voice,
    storeText,
    updatedAt: now,
    history: [...prev.history, { at: now, learn, voice, storeText }].slice(-200),
  }
  const dir = userDir(userId, env)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(consentPath(userId, env), JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 })
  return next
}

export type RecordResult = { recorded: true } | { recorded: false; reason: "learn_mode_off" | "voice_consent_off" }

/** Append one activity event — only when the user opted in. */
export function recordActivity(
  userId: string,
  ev: { at?: number; channel: Channel; intent: string; key: string; text?: string },
  env: Env = process.env,
): RecordResult {
  const c = readConsent(userId, env)
  if (!c.learn) return { recorded: false, reason: "learn_mode_off" }
  if (ev.channel === "voice" && !c.voice) return { recorded: false, reason: "voice_consent_off" }
  const row: ActivityEvent = {
    at: ev.at ?? Date.now(),
    channel: ev.channel,
    intent: ev.intent,
    key: ev.key,
  }
  if (c.storeText && typeof ev.text === "string") row.text = ev.text.slice(0, 2000)
  const p = activityPath(userId, env)
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
  fs.appendFileSync(p, JSON.stringify(row) + "\n", { encoding: "utf8", mode: 0o600 })
  return { recorded: true }
}

export function readActivity(userId: string, env: Env = process.env): ActivityEvent[] {
  const p = activityPath(userId, env)
  if (!fs.existsSync(p)) return []
  const out: ActivityEvent[] = []
  for (const line of fs.readFileSync(p, "utf8").split("\n")) {
    if (!line.trim()) continue
    try {
      const r = JSON.parse(line) as ActivityEvent
      if (typeof r.at === "number" && typeof r.key === "string") out.push(r)
    } catch {
      // skip corrupt line; never invent events
    }
  }
  return out
}

/** Delete everything stored for this user on this box. */
export function forgetUser(userId: string, env: Env = process.env): { deleted: boolean; path: string } {
  const dir = userDir(userId, env)
  const existed = fs.existsSync(dir)
  if (existed) fs.rmSync(dir, { recursive: true, force: true })
  return { deleted: existed, path: dir }
}

export function storageSummary(userId: string, env: Env = process.env): { path: string; exists: boolean; events: number; bytes: number } {
  const dir = userDir(userId, env)
  if (!fs.existsSync(dir)) return { path: dir, exists: false, events: 0, bytes: 0 }
  let bytes = 0
  for (const f of fs.readdirSync(dir)) bytes += fs.statSync(path.join(dir, f)).size
  return { path: dir, exists: true, events: readActivity(userId, env).length, bytes }
}
