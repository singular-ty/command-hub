/**
 * Companion Core — learned memory with provenance, on the persistent state volume ($COMPANION_STATE_DIR/memory/).
 * Every memory records source (task/conversation/operator), writer (companion | operator | import:<name>) and time.
 * Recall returns that provenance with each hit. The operator can list and forget; forgetting is a soft delete
 * (status='forgotten') so the audit trail survives. Same node:sqlite engine as the rest of the hub (no new DB dependency).
 * Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { DatabaseSync } from "node:sqlite"

type Env = Record<string, string | undefined>

/** Memory classes (directive §05): kept separate so the inspector can filter/correct/delete each. */
export const MEMORY_KINDS = ["conversation", "preference", "engineering", "historical", "agent", "ghostroot", "task"] as const

export interface Memory {
  id: string
  text: string
  kind: string
  source: string
  writer: string
  created_at: string
  status: "active" | "forgotten"
}

export function memoryDir(env: Env = process.env): string {
  const sd = env.COMPANION_STATE_DIR?.trim() || path.join(process.cwd(), "local-data", "companion-state")
  return path.join(sd, "memory")
}

export class MemoryStore {
  readonly db: DatabaseSync
  readonly file: string
  constructor(dir = memoryDir()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.file = path.join(dir, "learned.db")
    this.db = new DatabaseSync(this.file)
    try {
      fs.chmodSync(this.file, 0o600)
    } catch {
      /* non-POSIX */
    }
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY, text TEXT NOT NULL, kind TEXT NOT NULL, source TEXT NOT NULL,
  writer TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', sha256 TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS memories_sha ON memories(sha256) WHERE status='active';
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(id UNINDEXED, text);`)
  }
  close() {
    this.db.close()
  }
  /** Dedup by content hash: re-remembering the same text returns the existing row. */
  remember(m: { text: string; kind?: string; source: string; writer: string }): Memory & { duplicate: boolean } {
    const text = m.text.trim().slice(0, 2000)
    const sha = crypto.createHash("sha256").update(text.toLowerCase()).digest("hex")
    const dup = this.db.prepare("SELECT * FROM memories WHERE sha256=? AND status='active'").get(sha) as Memory | undefined
    if (dup) return { ...dup, duplicate: true }
    const row: Memory = { id: `mem_${crypto.randomBytes(8).toString("hex")}`, text, kind: (MEMORY_KINDS as readonly string[]).includes(m.kind ?? "") ? String(m.kind) : "conversation", source: m.source, writer: m.writer, created_at: new Date().toISOString(), status: "active" }
    this.db.prepare("INSERT INTO memories (id,text,kind,source,writer,created_at,status,sha256) VALUES (?,?,?,?,?,?,?,?)").run(row.id, row.text, row.kind, row.source, row.writer, row.created_at, row.status, sha)
    this.db.prepare("INSERT INTO memories_fts (id,text) VALUES (?,?)").run(row.id, row.text)
    return { ...row, duplicate: false }
  }
  /** Task-relevant recall: phatic turns ("hello", "thanks") and stopword-only queries retrieve nothing. */
  recall(query: string, k = 3): Memory[] {
    const terms = (query.toLowerCase().match(/[a-z0-9_]{3,}/g) ?? []).filter((t) => !STOP.has(t))
    if (!terms.length) return []
    const q = [...new Set(terms)].slice(0, 12).map((t) => `"${t}"`).join(" OR ")
    return this.db
      .prepare("SELECT m.* FROM memories_fts f JOIN memories m ON m.id=f.id WHERE memories_fts MATCH ? AND m.status='active' ORDER BY bm25(memories_fts) LIMIT ?")
      .all(q, Math.max(1, Math.min(k, 10))) as unknown as Memory[]
  }
  list(limit = 100, includeForgotten = false): Memory[] {
    return this.db.prepare(`SELECT * FROM memories ${includeForgotten ? "" : "WHERE status='active'"} ORDER BY created_at DESC LIMIT ?`).all(limit) as unknown as Memory[]
  }
  /** Operator correction: forget the old row, write the corrected text with writer=operator and a pointer to the old id. */
  correct(id: string, text: string): (Memory & { duplicate: boolean }) | null {
    const old = this.db.prepare("SELECT * FROM memories WHERE id=? AND status='active'").get(id) as Memory | undefined
    if (!old) return null
    this.forget(id)
    return this.remember({ text, kind: old.kind, source: `operator correction of ${id} (orig source: ${old.source})`, writer: "operator" })
  }
  forget(id: string): boolean {
    return Number(this.db.prepare("UPDATE memories SET status='forgotten' WHERE id=? AND status='active'").run(id).changes) > 0
  }
}

const STOP = new Set(
  "hello hey hiya there good morning afternoon evening night thanks thank you yes yeah nope okay what who how why when where which this that with from have has are was were will would could should can the and for you your yours our not but all any get got just like about into out please sure cool nice great ok".split(" "),
)

let shared: MemoryStore | null = null
export function memoryStore(): MemoryStore {
  return (shared ??= new MemoryStore())
}

export const fmtProvenance = (m: Memory) => `[memory ${m.id} · ${m.kind} · source=${m.source} · writer=${m.writer} · ${m.created_at}]`
