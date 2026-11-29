/**
 * Companion Core — persistent conversations + task state on SQLite (node:sqlite, the same engine the hub's DB Search
 * Suite already uses — no new database dependency). WAL journal so a crash mid-turn leaves every committed step on
 * disk; on open, tasks left "running" are marked "interrupted" and can be resumed.
 * NOT encrypted at rest (dir 0700 / file 0600 only) — labelled PARTIAL vs the AES-GCM threads store.
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"
import type { ChatMessage, TaskState, TaskStatus, TaskStep, ToolCall } from "../types"

type Env = Record<string, string | undefined>

export function coreDataDir(env: Env = process.env): string {
  // conversations/tasks follow the persistent state volume when one is mounted
  const st = env.COMPANION_STATE_DIR?.trim()
  return env.COMPANION_CORE_DATA_DIR?.trim() || (st ? path.join(st, "core") : path.join(process.cwd(), "local-data", "companion-core"))
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, agent TEXT NOT NULL DEFAULT 'companion',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  task_id TEXT, role TEXT NOT NULL, content TEXT NOT NULL, tool_calls TEXT, tool_call_id TEXT, tool_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_conv ON messages(conversation_id, id);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  objective TEXT NOT NULL, status TEXT NOT NULL, model TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, result TEXT, error TEXT
);
CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status);
CREATE TABLE IF NOT EXISTS task_steps (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, n INTEGER NOT NULL, kind TEXT NOT NULL,
  at TEXT NOT NULL, detail TEXT NOT NULL, PRIMARY KEY (task_id, n)
);
`

const now = () => new Date().toISOString()
const id = (p: string) => `${p}_${crypto.randomBytes(8).toString("hex")}`

export class CoreStore {
  readonly db: DatabaseSync
  readonly file: string
  /** ids of tasks this open() found mid-flight from a previous process (crash/restart) */
  readonly recovered: string[]

  constructor(dir = coreDataDir()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.file = path.join(dir, "core.db")
    this.db = new DatabaseSync(this.file)
    try {
      fs.chmodSync(this.file, 0o600)
    } catch {
      /* non-POSIX fs */
    }
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;")
    this.db.exec(SCHEMA)
    const stuck = this.db.prepare("SELECT id FROM tasks WHERE status IN ('running','queued')").all() as Array<{ id: string }>
    this.recovered = stuck.map((r) => r.id)
    if (stuck.length) this.db.prepare("UPDATE tasks SET status='interrupted', updated_at=? WHERE status IN ('running','queued')").run(now())
  }

  close() {
    this.db.close()
  }

  createConversation(title = "New conversation", agent = "companion"): string {
    const cid = id("conv")
    const t = now()
    this.db.prepare("INSERT INTO conversations (id,title,agent,created_at,updated_at) VALUES (?,?,?,?,?)").run(cid, title.slice(0, 120), agent, t, t)
    return cid
  }

  hasConversation(cid: string): boolean {
    return Boolean(this.db.prepare("SELECT 1 FROM conversations WHERE id=?").get(cid))
  }

  listConversations(limit = 50) {
    return this.db.prepare("SELECT id,title,agent,created_at,updated_at FROM conversations ORDER BY updated_at DESC LIMIT ?").all(limit)
  }

  appendMessage(cid: string, m: ChatMessage, taskId: string | null = null) {
    const t = now()
    this.db
      .prepare("INSERT INTO messages (conversation_id,task_id,role,content,tool_calls,tool_call_id,tool_name,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(cid, taskId, m.role, m.content, m.toolCalls ? JSON.stringify(m.toolCalls) : null, m.toolCallId ?? null, m.toolName ?? null, t)
    this.db.prepare("UPDATE conversations SET updated_at=? WHERE id=?").run(t, cid)
  }

  messages(cid: string, limit = 200): ChatMessage[] {
    const rows = this.db
      .prepare("SELECT role,content,tool_calls,tool_call_id,tool_name FROM (SELECT * FROM messages WHERE conversation_id=? ORDER BY id DESC LIMIT ?) ORDER BY id ASC")
      .all(cid, limit) as Array<{ role: ChatMessage["role"]; content: string; tool_calls: string | null; tool_call_id: string | null; tool_name: string | null }>
    return rows.map((r) => ({
      role: r.role,
      content: r.content,
      ...(r.tool_calls ? { toolCalls: JSON.parse(r.tool_calls) as ToolCall[] } : {}),
      ...(r.tool_call_id ? { toolCallId: r.tool_call_id } : {}),
      ...(r.tool_name ? { toolName: r.tool_name } : {}),
    }))
  }

  createTask(cid: string, objective: string, model: string): string {
    const tid = id("task")
    const t = now()
    this.db.prepare("INSERT INTO tasks (id,conversation_id,objective,status,model,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").run(tid, cid, objective.slice(0, 8000), "queued", model, t, t)
    return tid
  }

  setStatus(tid: string, status: TaskStatus, patch: { result?: string; error?: string } = {}) {
    this.db.prepare("UPDATE tasks SET status=?, updated_at=?, result=COALESCE(?,result), error=COALESCE(?,error) WHERE id=?").run(status, now(), patch.result ?? null, patch.error ?? null, tid)
  }

  addStep(tid: string, kind: TaskStep["kind"], detail: Record<string, unknown>): number {
    const row = this.db.prepare("SELECT COALESCE(MAX(n),0)+1 AS n FROM task_steps WHERE task_id=?").get(tid) as { n: number }
    this.db.prepare("INSERT INTO task_steps (task_id,n,kind,at,detail) VALUES (?,?,?,?,?)").run(tid, row.n, kind, now(), JSON.stringify(detail).slice(0, 200_000))
    this.db.prepare("UPDATE tasks SET updated_at=? WHERE id=?").run(now(), tid)
    return row.n
  }

  task(tid: string): TaskState | null {
    const r = this.db.prepare("SELECT * FROM tasks WHERE id=?").get(tid) as
      | { id: string; conversation_id: string; objective: string; status: TaskStatus; model: string; created_at: string; updated_at: string; result: string | null; error: string | null }
      | undefined
    if (!r) return null
    const steps = (this.db.prepare("SELECT n,kind,at,detail FROM task_steps WHERE task_id=? ORDER BY n").all(tid) as Array<{ n: number; kind: TaskStep["kind"]; at: string; detail: string }>).map((s) => ({ ...s, detail: JSON.parse(s.detail) as Record<string, unknown> }))
    return { id: r.id, conversationId: r.conversation_id, objective: r.objective, status: r.status, model: r.model, createdAt: r.created_at, updatedAt: r.updated_at, steps, result: r.result, error: r.error }
  }

  listTasks(status?: TaskStatus, limit = 50) {
    return status
      ? this.db.prepare("SELECT id,conversation_id,objective,status,model,updated_at FROM tasks WHERE status=? ORDER BY updated_at DESC LIMIT ?").all(status, limit)
      : this.db.prepare("SELECT id,conversation_id,objective,status,model,updated_at FROM tasks ORDER BY updated_at DESC LIMIT ?").all(limit)
  }
}
