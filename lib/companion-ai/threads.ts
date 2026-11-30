/**
 * Companion AI — conversation threads, persisted locally and encrypted at rest (AES-256-GCM, same key as the
 * companion memory) in local-data/companion/threads.enc. List / new / rename / delete / append / truncate.
 * Threads are the visible chat history; the spiral memory is the companion's own long-term glyph memory.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { companionDataDir } from "./config"
import { memoryKey, readSealed, seal } from "./memory"

export interface ThreadMessage {
  id: string
  role: "user" | "assistant"
  text: string
  at: number
  ok?: boolean
  meta?: Record<string, unknown>
}
export interface Thread {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: ThreadMessage[]
}
export interface ThreadSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  count: number
  preview: string
}

const MAX_THREADS = 300
const MAX_MESSAGES = 600

function file() {
  return path.join(companionDataDir(), "threads.enc")
}
/** Missing store → []. Unreadable store → MemoryIntegrityError (never [] — a later save would overwrite it). */
function load(): Thread[] {
  if (!fs.existsSync(file())) return []
  return readSealed<Thread[]>(file(), memoryKey().key, [])
}
function save(ts: Thread[]) {
  const f = file()
  fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 })
  const tmp = `${f}.${process.pid}.tmp`
  fs.writeFileSync(tmp, seal(JSON.stringify(ts.slice(0, MAX_THREADS)), memoryKey().key), { mode: 0o600 })
  fs.renameSync(tmp, f)
}
const newId = (p: string) => `${p}_${crypto.randomBytes(6).toString("hex")}`
const cleanTitle = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 80)

export function titleFrom(text: string): string {
  const t = cleanTitle(text.replace(/[`*#>_]/g, ""))
  return t.length > 48 ? `${t.slice(0, 47)}…` : t || "New chat"
}

export function listThreads(): ThreadSummary[] {
  return load()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((t) => ({ id: t.id, title: t.title, createdAt: t.createdAt, updatedAt: t.updatedAt, count: t.messages.length, preview: (t.messages[t.messages.length - 1]?.text ?? "").slice(0, 120) }))
}

export function getThread(id: string): Thread | null {
  return load().find((t) => t.id === id) ?? null
}

export function createThread(title?: string): Thread {
  const ts = load()
  const now = Date.now()
  const t: Thread = { id: newId("thr"), title: cleanTitle(title) || "New chat", createdAt: now, updatedAt: now, messages: [] }
  ts.unshift(t)
  save(ts)
  return t
}

export function renameThread(id: string, title: string): Thread | null {
  const ts = load()
  const t = ts.find((x) => x.id === id)
  if (!t || !cleanTitle(title)) return null
  t.title = cleanTitle(title)
  t.updatedAt = Date.now()
  save(ts)
  return t
}

export function deleteThread(id: string): boolean {
  const ts = load()
  const next = ts.filter((x) => x.id !== id)
  if (next.length === ts.length) return false
  save(next)
  return true
}

export function appendMessage(id: string, m: Omit<ThreadMessage, "id" | "at"> & { at?: number }): ThreadMessage | null {
  const ts = load()
  const t = ts.find((x) => x.id === id)
  if (!t) return null
  const msg: ThreadMessage = { id: newId("msg"), at: m.at ?? Date.now(), role: m.role, text: m.text.slice(0, 40_000), ok: m.ok, meta: m.meta }
  t.messages.push(msg)
  if (t.messages.length > MAX_MESSAGES) t.messages = t.messages.slice(-MAX_MESSAGES)
  if (t.title === "New chat" && m.role === "user") t.title = titleFrom(m.text)
  t.updatedAt = Date.now()
  save(ts)
  return msg
}

/** For regenerate: drop everything after the last user message and return that message. */
export function truncateToLastUser(id: string): ThreadMessage | null {
  const ts = load()
  const t = ts.find((x) => x.id === id)
  if (!t) return null
  let i = t.messages.length - 1
  while (i >= 0 && t.messages[i].role !== "user") i--
  if (i < 0) return null
  t.messages = t.messages.slice(0, i + 1)
  t.updatedAt = Date.now()
  save(ts)
  return t.messages[i]
}

/** Prior turns for the model prompt (excluding the newest user message, which is the prompt itself). */
export function historyFor(id: string, n = 12): Array<{ role: "user" | "assistant"; text: string }> {
  const t = getThread(id)
  if (!t) return []
  const msgs = t.messages.filter((m) => m.ok !== false)
  const prior = msgs[msgs.length - 1]?.role === "user" ? msgs.slice(0, -1) : msgs
  return prior.slice(-n).map((m) => ({ role: m.role, text: m.text }))
}
