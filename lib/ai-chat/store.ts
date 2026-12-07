/**
 * Server-side persistence for /ai-hub engine chats (AXIOS, Heimdall, ...).
 * SQLite via node:sqlite in the hub-data volume (default <cwd>/data/ai-chat/chats.sqlite, 0700 dir).
 * Override with HUB_AI_CHAT_DB (full path) or HUB_DATA_DIR. Nothing here is ever deleted by the app:
 * "archive" hides a thread from the list, messages stay on disk.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import fs from "node:fs"
import path from "node:path"
import { randomUUID } from "node:crypto"
import { DatabaseSync } from "node:sqlite"

export type ChatRole = "user" | "assistant"
export type StoredMessage = { id: number; role: ChatRole; content: string; meta: string | null; createdAt: number }
export type Conversation = {
  id: string
  engine: string
  title: string
  createdAt: number
  updatedAt: number
  archived: boolean
  messageCount: number
}

let db: DatabaseSync | null = null
let dbPathOpen = ""

export function resolveDbPath(): string {
  const explicit = process.env.HUB_AI_CHAT_DB?.trim()
  if (explicit) return explicit
  const dataDir = process.env.HUB_DATA_DIR?.trim() || path.join(process.cwd(), "data")
  return path.join(dataDir, "ai-chat", "chats.sqlite")
}

function open(): DatabaseSync {
  const p = resolveDbPath()
  if (db && dbPathOpen === p) return db
  if (db) {
    try {
      db.close()
    } catch {
      /* ignore */
    }
  }
  fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
  const d = new DatabaseSync(p)
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
  d.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      engine TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_conv_engine_updated ON conversations(engine, updated_at DESC);
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id TEXT NOT NULL REFERENCES conversations(id),
      role TEXT NOT NULL CHECK (role IN ('user','assistant')),
      content TEXT NOT NULL,
      meta TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, id);
  `)
  db = d
  dbPathOpen = p
  return d
}

/** Test helper: close the cached handle so a new HUB_AI_CHAT_DB path is picked up. */
export function closeChatDb(): void {
  if (db) {
    try {
      db.close()
    } catch {
      /* ignore */
    }
  }
  db = null
  dbPathOpen = ""
}

type ConvRow = { id: string; engine: string; title: string; created_at: number; updated_at: number; archived: number; n?: number }
const toConv = (r: ConvRow): Conversation => ({
  id: r.id,
  engine: r.engine,
  title: r.title,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  archived: r.archived === 1,
  messageCount: Number(r.n ?? 0),
})

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)
export const deriveTitle = (text: string) => clip(text.replace(/\s+/g, " ").trim(), 60) || "New chat"

export function createConversation(engine: string, title?: string, seed: { role: ChatRole; content: string; meta?: string | null }[] = []): Conversation {
  const d = open()
  const id = randomUUID()
  const now = Date.now()
  const firstUser = seed.find((m) => m.role === "user")
  d.prepare("INSERT INTO conversations (id, engine, title, created_at, updated_at, archived) VALUES (?,?,?,?,?,0)").run(
    id,
    engine,
    title ? clip(title, 120) : firstUser ? deriveTitle(firstUser.content) : "New chat",
    now,
    now,
  )
  seed.forEach((m, i) => appendMessage(id, m.role, m.content, m.meta ?? null, now + i))
  return getConversation(id)!
}

export function getConversation(id: string): Conversation | null {
  const r = open()
    .prepare(
      "SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS n FROM conversations c WHERE c.id = ?",
    )
    .get(id) as ConvRow | undefined
  return r ? toConv(r) : null
}

export function listConversations(opts: { engine?: string; limit?: number; includeArchived?: boolean } = {}): Conversation[] {
  const where: string[] = []
  const args: (string | number)[] = []
  if (opts.engine) {
    where.push("c.engine = ?")
    args.push(opts.engine)
  }
  if (!opts.includeArchived) where.push("c.archived = 0")
  args.push(Math.max(1, Math.min(200, opts.limit ?? 50)))
  const rows = open()
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS n FROM conversations c ${
        where.length ? "WHERE " + where.join(" AND ") : ""
      } ORDER BY c.updated_at DESC LIMIT ?`,
    )
    .all(...args) as ConvRow[]
  return rows.map(toConv)
}

export function appendMessage(conversationId: string, role: ChatRole, content: string, meta: string | null = null, at = Date.now()): StoredMessage {
  const d = open()
  const body = clip(content, 8000)
  const res = d
    .prepare("INSERT INTO messages (conversation_id, role, content, meta, created_at) VALUES (?,?,?,?,?)")
    .run(conversationId, role, body, meta ? clip(meta, 200) : null, at)
  d.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(Math.max(at, Date.now()), conversationId)
  return { id: Number(res.lastInsertRowid), role, content: body, meta: meta ? clip(meta, 200) : null, createdAt: at }
}

export function getMessages(conversationId: string, limit = 500): StoredMessage[] {
  const rows = open()
    .prepare(
      "SELECT id, role, content, meta, created_at FROM (SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC",
    )
    .all(conversationId, Math.max(1, Math.min(2000, limit))) as { id: number; role: ChatRole; content: string; meta: string | null; created_at: number }[]
  return rows.map((r) => ({ id: r.id, role: r.role, content: r.content, meta: r.meta, createdAt: r.created_at }))
}

/** Prior turns to hand to the model: last `limit` messages, error replies excluded. */
export function getContext(conversationId: string, limit = 30): { role: ChatRole; content: string }[] {
  return getMessages(conversationId, limit * 2)
    .filter((m) => m.meta !== "error")
    .slice(-limit)
    .map(({ role, content }) => ({ role, content }))
}

export function updateConversation(id: string, patch: { title?: string; archived?: boolean }): Conversation | null {
  const d = open()
  if (!getConversation(id)) return null
  if (patch.title !== undefined) d.prepare("UPDATE conversations SET title = ? WHERE id = ?").run(clip(patch.title, 120), id)
  if (patch.archived !== undefined) d.prepare("UPDATE conversations SET archived = ? WHERE id = ?").run(patch.archived ? 1 : 0, id)
  return getConversation(id)
}